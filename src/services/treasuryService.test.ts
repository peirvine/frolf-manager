import { doinkBalances, feeTotals, playerSummaries, treasuryTotals } from './treasuryService'
import type { Fee } from '../types'

const players = { a: { uid: "uid0", name: "Alice", doinks: "7" }, b: { uid: "uid1", name: "Bob", doinks: 60 } }
const payment = (player: string, amount: number) => ({ player, amount, paidAt: "2026-06-01T00:00:00.000Z" })
const fee: Fee = {
  name: "Dues", amount: 20, season: "Season 1", createdAt: "2026-05-01T00:00:00.000Z",
  members: { uid0: { assigned: true, paidAt: "2026-05-02T00:00:00.000Z" }, uid1: { assigned: true } },
}

describe("doinkBalances", () => {
  test("is what's owed, up to the cap, less what's been collected", () => {
    expect(doinkBalances(players, { x: payment("a", 2.5), y: payment("a", 1), z: payment("b", 50) }, "50")).toEqual([
      { key: "a", uid: "uid0", name: "Alice", owed: 7, paid: 3.5, chargedPaid: 0, chargedUnpaid: 0, due: 3.5 },
      { key: "b", uid: "uid1", name: "Bob", owed: 50, paid: 50, chargedPaid: 0, chargedUnpaid: 0, due: 0 },
    ])
  })

  test("never goes below zero when more was collected than is now owed", () => {
    expect(doinkBalances(players, { x: payment("a", 10) }, 50)[0]).toMatchObject({ paid: 10, due: 0 })
  })

  test("takes off what's on a charge, and gives it back if the charge goes", () => {
    const charge: Fee = { ...fee, amount: 4, members: { uid0: { assigned: true } } }
    const links = { c: { a: 4 }, gone: { a: 4 } }
    expect(doinkBalances(players, {}, 50, { c: charge }, links)[0]).toMatchObject({ chargedUnpaid: 4, chargedPaid: 0, due: 3 })
    expect(doinkBalances(players, {}, 50, { c: { ...charge, members: { uid0: { assigned: true, paidAt: "2026-06-02" } } } }, links)[0]).toMatchObject({ chargedPaid: 4, due: 3 })
    expect(doinkBalances(players, {}, 50, {}, links)[0]).toMatchObject({ chargedUnpaid: 0, due: 7 })
  })

  test("is empty without a fund", () => {
    expect(doinkBalances(undefined, undefined, 50)).toEqual([])
  })
})

test("totals add up charges and doinks", () => {
  expect(feeTotals(fee)).toEqual({ collected: 20, outstanding: 20 })
  expect(feeTotals({ ...fee, members: undefined })).toEqual({ collected: 0, outstanding: 0 })
  expect(treasuryTotals({ f: fee }, doinkBalances(players, { x: payment("a", 2) }, 50))).toEqual({ collected: 22, outstanding: 75 })
})

test("net is what the league owes a player less what they owe", () => {
  const credit = { player: "uid1", name: "Winnings", amount: 30.5, season: "Season 1", createdAt: "2026-05-01" }
  const [row] = playerSummaries([], { f: fee }, [], { a: credit, b: { ...credit, paidAt: "2026-05-02" } }).filter(item => item.uid === "uid1")
  expect(row).toMatchObject({ owes: 20, owed: 30.5, net: 10.5 })
})

test("player summaries keep people who left while they have something on record", () => {
  const members = [
    { id: "uid0", name: "Alice", membershipStatus: "Member" as const },
    { id: "gone", name: "Gary", membershipStatus: "Removed, you may reapply" as const },
    { id: "quiet", name: "Quinn", membershipStatus: "Removed, you may reapply" as const },
  ]
  const fees = { f: { ...fee, members: { gone: { assigned: true as const } } } }
  const rows = playerSummaries(members, fees, doinkBalances({ a: players.a, c: { ...players.a, doinks: 1 } }, {}, 50))
  expect(rows.map(row => [row.name, row.owes, row.doinks?.owed])).toEqual([["Alice", 0, 8], ["Gary", 20, undefined]])
})
