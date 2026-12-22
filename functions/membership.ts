// League membership rules, kept free of Firebase so they can be tested on their own. The strings match what the app
// has always saved (the "Memership" typo included), since the pages compare against them.

export const STATUS = {
  MEMBER: "Member",
  ADMIN: "Admin",
  PENDING: "Pending",
  REMOVED: "Removed, you may reapply",
  DENIED: "Memership Denied",
  BANNED: "Banned from the League",
  // Asked by an admin, not yet accepted: no access until they do
  INVITED: "Invited",
} as const

export type MembershipStatus = typeof STATUS[keyof typeof STATUS]
export type Role = "Admin" | "Member"

// The other names UDisc exports a player under
export interface UDiscAliases {
  league?: string
  event?: string
}

// A member's entry in a league's players list
export interface Member {
  id: string
  name?: string
  isAdmin?: boolean
  // Handles the league's money; held alongside being a member or an admin
  isTreasurer?: boolean
  membershipStatus?: MembershipStatus
  uDiscDisplayName?: string
  // Saved by a league admin
  uDiscAliases?: UDiscAliases
  // Copied from the member's own record
  userAliases?: UDiscAliases
}

// A league on a person's own record
export interface LeagueEntry {
  id?: string
  isAdmin?: boolean
  isTreasurer?: boolean
  membershipStatus?: MembershipStatus
}

// A person's record at users/<name uid>
export interface UserRecord {
  uid: string
  name?: string
  email?: string
  uDiscDisplayName?: string
  uDiscAliases?: UDiscAliases
  siteAdmin?: boolean
  leagues?: LeagueEntry[] | Record<string, LeagueEntry>
}

// A league's players as saved: a list, or an object keyed by slot, either of which can have empty slots
export type Players = Array<Partial<Member> | null> | Record<string, Partial<Member> | null> | null | undefined

// What each admin action does to a member's entry
export const ACTIONS: Record<string, Pick<Member, "membershipStatus" | "isAdmin" | "isTreasurer">> = {
  approve: { membershipStatus: STATUS.MEMBER, isAdmin: false },
  promote: { membershipStatus: STATUS.ADMIN, isAdmin: true },
  demote: { membershipStatus: STATUS.MEMBER, isAdmin: false },
  readd: { membershipStatus: STATUS.MEMBER, isAdmin: false },
  makeTreasurer: { isTreasurer: true },
  removeTreasurer: { isTreasurer: false },
  deny: { membershipStatus: STATUS.DENIED, isTreasurer: false },
  kick: { membershipStatus: STATUS.REMOVED, isTreasurer: false },
  ban: { membershipStatus: STATUS.BANNED, isTreasurer: false },
  unban: { membershipStatus: STATUS.PENDING },
}

// The role the database rules know a person by: only active members have one
export const roleFor = (membershipStatus: string | undefined): Role | null => (
  membershipStatus === STATUS.ADMIN ? "Admin" : membershipStatus === STATUS.MEMBER ? "Member" : null
)

// A league's players saved as a list or as an object keyed by slot, as just the real members
export const memberList = (players: Players): Member[] => (
  Object.values(players || {}).filter((member): member is Member => Boolean(member && member.id))
)

// `member` after an admin action; null if it isn't one we know
export const applyAction = <M extends Partial<Member>>(member: M, action: string): M | null => (ACTIONS[action] ? { ...member, ...ACTIONS[action] } : null)

// A new entry for someone asking to join (or an admin adding them straight in)
export const newMember = (user: Pick<UserRecord, "uid" | "name" | "uDiscDisplayName" | "uDiscAliases">, { admin = false, active = false } = {}): Member => ({
  id: user.uid,
  name: user.name,
  isAdmin: admin,
  membershipStatus: admin ? STATUS.ADMIN : active ? STATUS.MEMBER : STATUS.PENDING,
  uDiscDisplayName: user.uDiscDisplayName || "",
  ...(user.uDiscAliases ? { uDiscAliases: user.uDiscAliases } : {}),
})

// The player's own league list (kept on their user record) with this league's entry set, or removed when `entry` is null
export const withLeagueEntry = (leagues: UserRecord["leagues"] | null, league: string, entry: Omit<LeagueEntry, "id"> | null): LeagueEntry[] => {
  const others = Object.values(leagues || {}).filter(item => item && item.id && item.id !== league)
  return entry ? [...others, { id: league, ...entry }] : others
}

// { uid: role } for every active member, the map the database rules check
export const rolesOf = (players: Players): Record<string, Role> => Object.fromEntries(
  memberList(players).map(member => [member.id, roleFor(member.membershipStatus)]).filter((entry): entry is [string, Role] => Boolean(entry[1]))
)

// { uid: true } for active members who are treasurers, the other map the database rules check
export const treasurersOf = (players: Players): Record<string, true> => Object.fromEntries(
  memberList(players).filter(member => member.isTreasurer && roleFor(member.membershipStatus)).map(member => [member.id, true as const])
)

// Whether another active member already plays under this UDisc name. Ratings and stats are kept by name, so two members
// sharing one would share their history.
export const nameTaken = (members: Member[], uid: string, name: string | undefined): boolean => {
  const wanted = String(name || "").trim().toLowerCase()
  return wanted !== "" && members.some(member => member.id !== uid && roleFor(member.membershipStatus) && String(member.uDiscDisplayName || "").trim().toLowerCase() === wanted)
}

// A league id from its name: the first letters of each word plus a number, as the app has always made them
export const leagueIdFor = (name: string, random: () => number = Math.random): string => {
  const initials = (String(name).match(/\b(\w)/g) || ["l"]).join("")
  return initials.concat(String(Math.floor(random() * 10000))).toLowerCase()
}
