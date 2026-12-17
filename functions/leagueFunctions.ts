import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { STATUS, applyAction, roleFor, newMember, leagueIdFor, type LeagueEntry, type Member, type UDiscAliases } from './membership.ts'
import { db, read, requireSignIn, requireText, allUsers, findUser, requireLeague, requireLeagueAdmin, changePlayers, setUserLeague, isSiteAdmin, seedLeagueElo, type Data, type KeyedUser } from './access.ts'

// League and membership changes. The browser can't change who is in a league or what they may do, so every one of
// these goes through here and checks who is asking.

const entryFor = (member: Member): Omit<LeagueEntry, "id"> => ({
  isAdmin: Boolean(member.isAdmin), membershipStatus: member.membershipStatus, ...(member.isTreasurer ? { isTreasurer: true } : {}),
})

// A league's settings, as far as these functions read them
interface LeagueInfo {
  suspended?: boolean
  acceptingPlayers?: boolean
}

// Text a caller sent, trimmed and capped; anything else is blank
const shortText = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, 100) : '')
const field = (value: unknown, key: string): unknown => (value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined)

// Someone asking to join a league that takes new players (or reapplying after being removed)
export const joinLeague = onCall<Data>(async ({ auth, data }) => {
  const uid = requireSignIn(auth)
  const league = await requireLeague(data?.league)
  const info = (await read<LeagueInfo>(`${league}/info`)) || {}
  if (info.suspended) throw new HttpsError('failed-precondition', 'This league is closed.')
  const user = await findUser(uid)
  if (!user) throw new HttpsError('failed-precondition', 'Your account is not set up yet.')

  let problem: string | null = null
  let joined: Member | null = null
  await changePlayers(league, (members) => {
    problem = null
    joined = null
    const existing = members.find(member => member.id === uid)
    if (existing && existing.membershipStatus !== STATUS.REMOVED) { problem = 'You already have a place in this league.'; return undefined }
    if (!existing && !info.acceptingPlayers) { problem = 'This league is not taking new players.'; return undefined }
    const entry: Member = { ...(existing || newMember({ ...user, uDiscAliases: undefined })), membershipStatus: STATUS.PENDING, isAdmin: false }
    if (user.uDiscAliases) entry.userAliases = user.uDiscAliases
    joined = entry
    return existing ? members.map(member => (member.id === uid ? entry : member)) : [...members, entry]
  })
  if (problem || !joined) throw new HttpsError('failed-precondition', problem || 'Could not join the league.')
  await setUserLeague(user, league, entryFor(joined))
  return { ok: true }
})

export const leaveLeague = onCall<Data>(async ({ auth, data }) => {
  const uid = requireSignIn(auth)
  const league = await requireLeague(data?.league)
  await changePlayers(league, members => members.filter(member => member.id !== uid))
  await setUserLeague(await findUser(uid), league, null)
  return { ok: true }
})

// Admin actions on a member: approve, promote, demote, makeTreasurer, removeTreasurer, readd, deny, kick, ban, unban, and add (a person not in the
// league yet, who becomes a member straight away)
export const setMemberStatus = onCall<Data>(async ({ auth, data }) => {
  const league = await requireLeagueAdmin(auth, data?.league)
  const memberId = requireText(data?.memberId, 'member')
  const action = requireText(data?.action, 'action', 20)
  const user = await findUser(memberId)

  let problem: string | null = null
  let updated: Member | null = null
  await changePlayers(league, (members) => {
    problem = null
    updated = null
    const existing = members.find(member => member.id === memberId)
    if (action === 'add') {
      if (existing) { problem = 'That person is already in the league.'; return undefined }
      if (!user) { problem = 'No such user.'; return undefined }
      const added: Member = { ...newMember(user, { active: true }), ...(user.uDiscAliases ? { userAliases: user.uDiscAliases } : {}) }
      delete added.uDiscAliases
      updated = added
      return [...members, added]
    }
    if (!existing) { problem = 'That person is not in the league.'; return undefined }
    if (action === 'makeTreasurer' && !roleFor(existing.membershipStatus)) { problem = 'Only active members can be treasurer.'; return undefined }
    const changed = applyAction(existing, action)
    if (!changed) { problem = 'Unknown action.'; return undefined }
    updated = changed
    const admins = members.filter(member => member.membershipStatus === STATUS.ADMIN)
    if (existing.membershipStatus === STATUS.ADMIN && changed.membershipStatus !== STATUS.ADMIN && admins.length === 1) {
      problem = 'A league needs at least one admin.'
      return undefined
    }
    return members.map(member => (member.id === memberId ? changed : member))
  })
  if (problem || !updated) throw new HttpsError('failed-precondition', problem || 'Could not change the member.')
  await setUserLeague(user, league, entryFor(updated))
  // Someone who becomes a member starts the season on 1000
  await seedLeagueElo(league)
  return { ok: true }
})

// An admin editing the UDisc names saved on a member's entry (used to match them on scorecards)
export const updateMember = onCall<Data>(async ({ auth, data }) => {
  const league = await requireLeagueAdmin(auth, data?.league)
  const memberId = requireText(data?.memberId, 'member')
  const name = shortText(data?.uDiscDisplayName)
  const aliases: UDiscAliases = { league: shortText(field(data?.uDiscAliases, 'league')), event: shortText(field(data?.uDiscAliases, 'event')) }

  let found = false
  await changePlayers(league, (members) => {
    found = members.some(member => member.id === memberId)
    return found ? members.map(member => (member.id === memberId ? { ...member, uDiscDisplayName: name, uDiscAliases: aliases } : member)) : undefined
  })
  if (!found) throw new HttpsError('not-found', 'That person is not in the league.')
  await seedLeagueElo(league)
  return { ok: true }
})

// Copies a player's UDisc names from their own record onto their entry in every league they're in. Each league keeps
// its own copy so pages never need to read another member's account.
const copyNames = (member: Member, user: KeyedUser): Member => ({
  ...member,
  ...(user.uDiscDisplayName ? { uDiscDisplayName: user.uDiscDisplayName } : {}),
  ...(user.uDiscAliases ? { userAliases: user.uDiscAliases } : {}),
})

// The leagues on a person's record that have an id
const leaguesOf = (user: KeyedUser): Array<LeagueEntry & { id: string }> => (
  Object.values(user.leagues || {}).filter((item): item is LeagueEntry & { id: string } => Boolean(item && item.id))
)

export const syncMyNames = onCall<Data>(async ({ auth }) => {
  const uid = requireSignIn(auth)
  const user = await findUser(uid)
  if (!user) throw new HttpsError('failed-precondition', 'Your account is not set up yet.')
  const leagues = leaguesOf(user)
  await Promise.all(leagues.map(item => changePlayers(item.id, members => (
    members.some(member => member.id === uid) ? members.map(member => (member.id === uid ? copyNames(member, user) : member)) : undefined
  ))))
  // A member who just set their UDisc name can now be rated
  await Promise.all(leagues.map(item => seedLeagueElo(item.id)))
  return { ok: true }
})

// For names saved before the lists stayed in step with their accounts
export const syncLeagueNames = onCall<Data>(async ({ auth, data }) => {
  const league = await requireLeagueAdmin(auth, data?.league)
  const users = await allUsers()
  let changed = 0
  await changePlayers(league, members => members.map(member => {
    const user = users.find(item => item.uid === member.id)
    if (!user) return member
    const next = copyNames(member, user)
    if (JSON.stringify(next) !== JSON.stringify(member)) changed++
    return next
  }))
  await seedLeagueElo(league)
  return { changed }
})

// A new league, with the person making it as its first admin
export const createLeague = onCall<Data>(async ({ auth, data }) => {
  const uid = requireSignIn(auth)
  const leagueName = requireText(data?.leagueName, 'league name', 60)
  const user = await findUser(uid)
  if (!user) throw new HttpsError('failed-precondition', 'Your account is not set up yet.')

  const index = (await read<Record<string, string>>('leagueIndex')) || {}
  let id = leagueIdFor(leagueName)
  for (let tries = 0; index[id] && tries < 50; tries++) id = leagueIdFor(leagueName)
  if (index[id]) throw new HttpsError('already-exists', 'Could not make a league id. Try a different name.')

  const admin: Member = { ...newMember(user, { admin: true }) }
  delete admin.uDiscAliases
  if (user.uDiscAliases) admin.userAliases = user.uDiscAliases
  const writes: Record<string, unknown> = {
    [`leagueIndex/${id}`]: leagueName,
    [`${id}/info`]: {
      leagueName, leagueAcronym: id, doinkFund: Boolean(data?.doink), acceptingPlayers: true,
      blurb: '', currentSeason: 'Season 1', isPreseason: true,
      // Every new league starts on the free plan; Stripe (or a site admin) moves it up from there
      plan: 'free', planSource: 'default',
    },
    [`${id}/players`]: [admin],
    [`${id}/memberRoles/${uid}`]: 'Admin',
  }
  if (data?.doink) writes[`${id}/doinkfund`] = { players: [{ doinks: 0, name: user.name, uid }], maxDoink: 50 }
  await db().ref().update(writes)
  await setUserLeague(user, id, entryFor(admin))
  // The creator starts the first season on 1000
  await seedLeagueElo(id)
  return { league: id }
})

// Removes the league and every record of it, including on its members' accounts
export const deleteLeague = onCall<Data>(async ({ auth, data }) => {
  const league = await requireLeagueAdmin(auth, data?.league)
  const writes: Record<string, unknown> = { [league]: null, [`leagueIndex/${league}`]: null }
  for (const user of await allUsers()) {
    const leagues = leaguesOf(user)
    if (leagues.some(item => item.id === league)) writes[`users/${user.key}/leagues`] = leagues.filter(item => item.id !== league)
  }
  await db().ref().update(writes)
  return { ok: true }
})

// Site admins only: the people on the site
export const listUsers = onCall<Data>(async ({ auth, data }) => {
  const uid = requireSignIn(auth)
  const siteAdmin = await isSiteAdmin(uid)
  if (!siteAdmin) await requireLeagueAdmin(auth, data?.league)
  return (await allUsers()).map(user => ({
    key: user.key, uid: user.uid, name: user.name, email: user.email, uDiscDisplayName: user.uDiscDisplayName || '',
    ...(siteAdmin ? { siteAdmin: user.siteAdmin === true } : {}),
  }))
})
