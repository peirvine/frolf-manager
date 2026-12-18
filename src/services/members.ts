import type { LeagueMember } from '../types'

// A league's players are saved as a list or an object keyed by slot, and entries deleted by hand can leave empty
// slots; either way, only entries with an id are members
export const isMember = (member: LeagueMember | null | undefined): member is LeagueMember => Boolean(member && member.id)

// Someone currently in the league. Pending, removed, denied and banned people stay in the list but don't count in rankings
export const isActiveMember = (member: LeagueMember | null | undefined): member is LeagueMember => isMember(member) && (member.membershipStatus === "Member" || member.membershipStatus === "Admin")
