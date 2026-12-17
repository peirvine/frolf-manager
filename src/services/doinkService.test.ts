import { claimRoundDoinks } from './doinkService'
import * as db from './testUtils/fakeFirebase'
import { leagueData, parsedCard } from './testUtils/fixtures'
import type { DoinkPlayer } from '../types'

jest.mock('../firebase', () => require('./testUtils/fakeFirebase'))

const players = parsedCard({ scores: { Alice: 0, Bob: 6 } }).playerArray

const seed = (fund?: Record<string, DoinkPlayer>) => {
  const data = leagueData("maftb", ["Alice", "Bob", "Cara"])
  if (fund) data.maftb.doinkfund = { players: fund }
  db.reset(data)
}

describe("claimRoundDoinks", () => {
  test("claims only for fund players on the card, matched by account rather than the fund's name", async () => {
    seed({
      a: { uid: "uid0", name: "Some Google name", doinks: 5, roundDoinks: 2 },
      c: { uid: "uid2", name: "Alice", doinks: 4, roundDoinks: 4 },
    })
    // Bob isn't in the fund, so he isn't listed at all
    expect(await claimRoundDoinks("maftb", players)).toEqual({ doinks: { Alice: 2 }, taken: { a: 2 } })
  })

  test("lists a player with nothing waiting as 0 and takes nothing from them", async () => {
    seed({ a: { uid: "uid0", doinks: 3 }, b: { uid: "uid1", doinks: 1, roundDoinks: -1 } })
    expect(await claimRoundDoinks("maftb", players)).toEqual({ doinks: { Alice: 0, Bob: 0 }, taken: {} })
  })

  test("adds up a player who joined the fund twice", async () => {
    seed({ a: { uid: "uid0", doinks: 2, roundDoinks: 2 }, b: { uid: "uid0", doinks: 1, roundDoinks: 1 } })
    expect(await claimRoundDoinks("maftb", players)).toEqual({ doinks: { Alice: 3 }, taken: { a: 2, b: 1 } })
  })

  test("claims nothing when nobody has joined the fund", async () => {
    seed()
    expect(await claimRoundDoinks("maftb", players)).toEqual({ doinks: {}, taken: {} })
  })
})
