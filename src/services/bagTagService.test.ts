import { calculateBagTags, compareRankings, rankingSystemOf, replayBagTags, sortedBagTags, summarizeBagTag } from "./bagTagService"
import type { ScorecardMap } from "../types"

const holes = ["3", "3", "3"]
const card = (date: string, totals: Record<string, number>) => ({
  Course: "c", Layout: "l", Par: "9", Date: date,
  Players: [{ player: "Par", total: 9, plusMinus: "0", holes }, ...Object.entries(totals).map(([player, total]) => ({ player, total: String(total), plusMinus: "0", holes }))],
})

describe("calculateBagTags", () => {
  it("gives new players the next tag in the order they finished", () => {
    const tags = calculateBagTags({ a: card("2024-01-01 1000", { Bo: 30, Al: 28, Cy: 35 }) })
    expect(sortedBagTags(tags).map(t => t.player)).toEqual(["Al", "Bo", "Cy"])
  })

  it("swaps tags among the players on a card by finishing order", () => {
    const cards: ScorecardMap = {
      a: card("2024-01-01 1000", { Al: 28, Bo: 30, Cy: 35 }),
      b: card("2024-01-08 1000", { Al: 40, Cy: 30 }),
    }
    // Al held 1 and Cy held 3; Cy won round two, so Cy takes 1 and Al takes 3
    expect(calculateBagTags(cards)).toEqual({ Al: 3, Bo: 2, Cy: 1 })
  })

  it("plays rounds oldest first whatever their keys", () => {
    const cards: ScorecardMap = {
      z: card("2024-01-01 1000", { Al: 28, Bo: 30 }),
      a: card("2024-01-08 1000", { Al: 40, Bo: 30 }),
    }
    expect(calculateBagTags(cards)).toEqual({ Al: 2, Bo: 1 })
  })

  it("ignores off-season rounds", () => {
    const cards: ScorecardMap = {
      a: card("2024-01-01 1000", { Al: 28, Bo: 30 }),
      b: { ...card("2024-01-08 1000", { Al: 40, Bo: 30 }), isOffSeason: true },
    }
    expect(calculateBagTags(cards)).toEqual({ Al: 1, Bo: 2 })
  })

  it("leaves tied players where they were and skips people who aren't players", () => {
    const cards: ScorecardMap = { a: card("2024-01-01 1000", { Al: 30, Bo: 30, Guest: 20 }) }
    expect(calculateBagTags(cards, name => name !== "Guest")).toEqual({ Al: 1, Bo: 2 })
  })
})

describe("rankingSystemOf", () => {
  it("defaults to Elo", () => {
    expect(rankingSystemOf(undefined)).toBe("elo")
    expect(rankingSystemOf("bagTag")).toBe("bagTag")
  })
})

describe("replayBagTags", () => {
  const cards: ScorecardMap = {
    a: card("2024-01-01 1000", { Al: 28, Bo: 30, Cy: 35 }),
    b: card("2024-01-08 1000", { Al: 40, Cy: 30, Di: 50 }),
  }

  it("keeps the tags from before the latest round", () => {
    const { tags, previous } = replayBagTags(cards)
    expect(previous).toEqual({ Al: 1, Bo: 2, Cy: 3 })
    expect(tags).toEqual({ Al: 3, Bo: 2, Cy: 1, Di: 4 })
  })

  it("records each player's tag round by round", () => {
    const { history } = replayBagTags(cards)
    expect(history.Al.map(r => [r.from, r.tag])).toEqual([[undefined, 1], [1, 3]])
    expect(history.Di.map(r => [r.from, r.tag])).toEqual([[undefined, 4]])
    expect(history.Bo).toHaveLength(1)
  })
})

describe("compareRankings", () => {
  it("ranks players in both orders and shows how far apart they are", () => {
    const rows = compareRankings({ Al: 1100, Bo: 1050, Cy: 900, Guest: 1500 }, { Al: 3, Bo: 1, Cy: 2 })
    expect(rows.map(r => [r.player, r.eloRank, r.tagRank, r.difference])).toEqual([["Bo", 2, 1, 1], ["Cy", 3, 2, 1], ["Al", 1, 3, -2]])
  })

  it("is empty without ratings", () => {
    expect(compareRankings(undefined, { Al: 1 })).toEqual([])
  })
})

describe("summarizeBagTag", () => {
  const replay = replayBagTags({
    a: card("2024-01-01 1000", { Al: 28, Bo: 30, Cy: 35 }),
    b: card("2024-01-08 1000", { Al: 40, Cy: 30 }),
  })

  it("gives a player's tag, place and last move", () => {
    expect(summarizeBagTag(replay, "Al")).toEqual({ tag: 3, rank: 3, players: 3, lastChange: -2 })
    expect(summarizeBagTag(replay, "Cy")).toMatchObject({ tag: 1, lastChange: 2 })
  })

  it("is empty for someone without a tag", () => {
    expect(summarizeBagTag(replay, "Zed")).toEqual({ tag: null, rank: null, players: 3, lastChange: null })
  })
})
