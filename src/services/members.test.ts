import { isActiveMember } from './members'
import type { LeagueMember } from '../types'

const person = (membershipStatus: string): LeagueMember => ({ id: "u1", name: "Alice", membershipStatus } as LeagueMember)

test("only members and admins count as being in the league", () => {
  expect(isActiveMember(person("Member"))).toBe(true)
  expect(isActiveMember(person("Admin"))).toBe(true)
  for (const status of ["Pending", "Removed, you may reapply", "Memership Denied", "Banned from the League"]) {
    expect(isActiveMember(person(status))).toBe(false)
  }
  expect(isActiveMember(null)).toBe(false)
})
