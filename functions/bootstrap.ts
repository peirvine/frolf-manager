import { memberList, rolesOf, treasurersOf, type Players } from './membership.ts'
import { PERMANENT_SITE_ADMIN_UID, db, read, allUsers, seedLeagueElo } from './access.ts'

export interface BootstrapResult {
  siteAdmins: number
  leagues: number
  namesCopied: number
}

// One-time (and safe to run again): fills in what the database rules rely on from the data as it stands now.
//  - siteAdmins/<uid>: every site admin
//  - <league>/memberRoles/<uid>: every active member's role
//  - each member's saved UDisc names, copied from their account
// The bootstrapAccess function runs this for the site owner; scripts/bootstrapAccess.ts runs it from a terminal
// (against the emulator, or the real database with credentials).
export const bootstrap = async (): Promise<BootstrapResult> => {
  const users = await allUsers()
  const writes: Record<string, unknown> = {}
  const siteAdmins: Record<string, true> = { [PERMANENT_SITE_ADMIN_UID]: true }
  users.filter(user => user.siteAdmin === true && user.uid).forEach(user => { siteAdmins[user.uid] = true })
  writes.siteAdmins = siteAdmins

  const index = (await read<Record<string, string>>('leagueIndex')) || {}
  let leagues = 0
  let names = 0
  await Promise.all(Object.keys(index).map(async (id) => {
    const members = memberList(await read<Players>(`${id}/players`))
    const synced = members.map(member => {
      const user = users.find(item => item.uid === member.id)
      if (!user) return member
      const next = {
        ...member,
        ...(user.uDiscDisplayName && !member.uDiscDisplayName ? { uDiscDisplayName: user.uDiscDisplayName } : {}),
        ...(user.uDiscAliases ? { userAliases: user.uDiscAliases } : {}),
      }
      if (JSON.stringify(next) !== JSON.stringify(member)) names++
      return next
    })
    leagues++
    writes[`${id}/players`] = synced.length ? synced : null
    writes[`${id}/memberRoles`] = rolesOf(synced)
    writes[`${id}/treasurers`] = treasurersOf(synced)
  }))
  await db().ref().update(writes)
  // Every active member of every league has a rating this season (existing ones are left alone)
  await Promise.all(Object.keys(index).map(id => seedLeagueElo(id)))
  return { siteAdmins: Object.keys(siteAdmins).length, leagues, namesCopied: names }
}
