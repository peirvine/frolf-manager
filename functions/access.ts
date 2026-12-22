import { createRequire } from 'node:module'
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https'
import type { App } from 'firebase-admin/app'
import type { Database } from 'firebase-admin/database'
import type { Auth as AdminAuth } from 'firebase-admin/auth'
import { memberList, roleFor, rolesOf, treasurersOf, withLeagueEntry, type LeagueEntry, type Member, type Players, type Role, type UserRecord } from './membership.ts'
import { eloSeedWrites } from './seeding.ts'

const require = createRequire(import.meta.url)

// Who is calling a function, if they're signed in
export type Auth = CallableRequest["auth"]

// What a callable function is sent: checked field by field before it's used
export type Data = Record<string, unknown> | null | undefined

// A person's record with the key it's saved under ("<name> <uid>")
export type KeyedUser = UserRecord & { key: string }

// The site's owner: always a site admin, and nobody (including themselves) can take it away
export const PERMANENT_SITE_ADMIN_UID = "sVg8LJeG6SOuNHbIGdS5g2UVGI82"

// firebase-admin is slow to load, so it's loaded on first use: the emulator gives up if loading the functions takes
// too long (it does on slow disks)
let app: App | undefined
const adminApp = (): App => {
  const { initializeApp } = require('firebase-admin/app') as typeof import('firebase-admin/app')
  // DATABASE_URL (in functions/.env) is only needed if the Realtime Database isn't the project's default one
  if (!app) app = initializeApp(process.env.DATABASE_URL ? { databaseURL: process.env.DATABASE_URL } : undefined)
  return app
}
export const db = (): Database => (require('firebase-admin/database') as typeof import('firebase-admin/database')).getDatabase(adminApp())
export const authAdmin = (): AdminAuth => (require('firebase-admin/auth') as typeof import('firebase-admin/auth')).getAuth(adminApp())

// The value at `path`, as the shape that path is known to hold; null when there's nothing there
export const read = async <T = unknown>(path: string): Promise<T | null> => (await db().ref(path).get()).val() as T | null

export const requireSignIn = (auth: Auth | null): string => {
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.')
  return auth.uid
}

export const requireText = (value: unknown, name: string, max = 200): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new HttpsError('invalid-argument', `Missing or invalid ${name}.`)
  return value.trim()
}

// Users are saved under "<name> <uid>", so they're found by reading the list
export const allUsers = async (): Promise<KeyedUser[]> => (
  Object.entries((await read<Record<string, UserRecord | null>>('users')) || {})
    .filter((entry): entry is [string, UserRecord] => Boolean(entry[1]))
    .map(([key, user]) => ({ key, ...user }))
)
export const findUser = async (uid: string): Promise<KeyedUser | null> => (await allUsers()).find(user => user.uid === uid) || null

export const isSiteAdmin = async (uid: string): Promise<boolean> => uid === PERMANENT_SITE_ADMIN_UID || (await findUser(uid))?.siteAdmin === true

export const requireSiteAdmin = async (auth: Auth): Promise<string> => {
  const uid = requireSignIn(auth)
  if (!(await isSiteAdmin(uid))) throw new HttpsError('permission-denied', 'Site admins only.')
  return uid
}

export const requireLeague = async (league: unknown): Promise<string> => {
  const id = requireText(league, 'league')
  if (!(await read(`leagueIndex/${id}`))) throw new HttpsError('not-found', 'No such league.')
  return id
}

// The caller's role in the league ("Admin", "Member" or null), from the league's players list
export const roleIn = async (league: string, uid: string): Promise<Role | null> => (
  roleFor(memberList(await read<Players>(`${league}/players`)).find(member => member.id === uid)?.membershipStatus)
)

// League admins (and site admins) may run a league's admin actions. Gives back the league, now known to exist.
// A suspended league is closed to its own admins, except for what `allowSuspended` lets through (managing billing).
export const requireLeagueAdmin = async (auth: Auth, league: unknown, { allowSuspended = false } = {}): Promise<string> => {
  const uid = requireSignIn(auth)
  const id = await requireLeague(league)
  if (await isSiteAdmin(uid)) return id
  if ((await roleIn(id, uid)) !== 'Admin') throw new HttpsError('permission-denied', 'Only league admins can do that.')
  if (!allowSuspended && (await read(`${id}/info/suspended`)) === true) throw new HttpsError('failed-precondition', 'This league is suspended.')
  return id
}

// Keeps a person to `max` goes of something within `windowMs`, so one account can't flood the database or our inbox
export const rateLimit = async (kind: string, uid: string, max: number, windowMs: number): Promise<void> => {
  const now = Date.now()
  let allowed = true
  await db().ref(`rateLimits/${kind}/${uid}`).transaction((current: number[] | null) => {
    const recent = (current || []).filter(time => now - time < windowMs)
    allowed = recent.length < max
    return allowed ? [...recent, now] : recent
  })
  if (!allowed) throw new HttpsError('resource-exhausted', "That's a lot in a short time. Try again later.")
}

// Replaces a league's players with what `change` makes of the current list of real members. Returning undefined from
// `change` leaves the list alone. Saved as a list, and the role maps the database rules use are kept in step.
export const changePlayers = async (league: string, change: (members: Member[]) => Member[] | undefined): Promise<{ committed: boolean; players: Member[] }> => {
  // The update can run more than once (first against a guess at the data, then the real thing), so `change` must set
  // anything it reports from scratch each time
  // A transaction first tries a guess of null before it has seen the real data. Giving up on the guess would stop it
  // there, so a "no change" answer to it returns null instead, which the database rejects and retries with the real list.
  const result = await db().ref(`${league}/players`).transaction((current: Players) => {
    const next = change(memberList(current))
    return next === undefined && current === null ? null : next
  })
  const saved = result.snapshot.val() as Players
  if (result.committed) await syncRoles(league)
  return { committed: result.committed, players: memberList(saved) }
}

// Rewrites the role maps from the players list as it is now, and again if the list changed meanwhile, so two changes at
// once can't leave the older one's roles behind
const syncRoles = async (league: string): Promise<void> => {
  for (let tries = 0; tries < 5; tries++) {
    const players = await read<Players>(`${league}/players`)
    await db().ref(league).update({ memberRoles: rolesOf(players), treasurers: treasurersOf(players) })
    if (JSON.stringify(await read<Players>(`${league}/players`)) === JSON.stringify(players)) return
  }
}

// Makes sure every active member has a rating (1000) and a rating change (0) for the league's current season. It only
// adds what's missing, so it's safe to call whenever members or their names change.
export const seedLeagueElo = async (league: string): Promise<void> => {
  const season = await read<string | number>(`${league}/info/currentSeason`)
  if (season === null || season === undefined) return
  const [players, currentElo, eloDelta] = await Promise.all([
    read<Players>(`${league}/players`), read<Record<string, number>>(`${league}/currentElo/${season}`), read<Record<string, number>>(`${league}/eloDelta/${season}`),
  ])
  const writes = eloSeedWrites({ league, season, players, currentElo, eloDelta })
  if (Object.keys(writes).length) await db().ref().update(writes)
}

// Sets (or, with null, removes) this league on the player's own record
export const setUserLeague = async (user: KeyedUser | null, league: string, entry: Omit<LeagueEntry, "id"> | null): Promise<void> => {
  if (!user) return
  await db().ref(`users/${user.key}/leagues`).transaction((current: UserRecord["leagues"] | null) => withLeagueEntry(current, league, entry))
}
