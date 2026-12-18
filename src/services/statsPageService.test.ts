import { buildCourseRows, buildPlayerRows, buildRoundRecords, countOffSeason, doinksByPlayer, eloRange, formatVsPar } from './statsPageService'
import type { ScorecardMap, StoredCard } from '../types'

const card = (course: string, date: string, scores: Record<string, number>, par = 54, extra: Partial<StoredCard> = {}): StoredCard => ({
  Course: course,
  Layout: "Main",
  Date: date,
  Par: par,
  Players: [
    { player: "Par", total: par, plusMinus: "", holes: Array(18).fill("3") },
    ...Object.entries(scores).map(([player, total]) => ({ player, total, plusMinus: "", holes: Array(18).fill("3") })),
  ],
  ...extra,
})

const cards: ScorecardMap = {
  a: card("Oak Hill", "2026-05-01", { Sam: 54, Pat: 60 }),
  b: card("Oak Hill", "2026-05-08", { Sam: 50 }),
  c: card("(Off-Season) Pine Ridge", "2026-05-09", { Pat: 57 }, 54, { isOffSeason: true }),
}

describe("buildPlayerRows", () => {
  it("counts rounds, scores against par and the best round, ignoring the Par row", () => {
    const rows = buildPlayerRows(cards)
    expect(rows.map(row => row.player)).toEqual(["Pat", "Sam"])
    const sam = rows.find(row => row.player === "Sam")
    expect(sam).toMatchObject({ rounds: 2, averageVsPar: -2, best: { vsPar: -4, course: "Oak Hill" } })
    expect(rows.find(row => row.player === "Pat")).toMatchObject({ rounds: 2, averageVsPar: 4.5 })
  })

  it("only counts the given members, whatever the case", () => {
    expect(buildPlayerRows(cards, ["sam"]).map(row => row.player)).toEqual(["Sam"])
  })

  it("has no average without a par, and counts aces", () => {
    const noPar = card("Oak Hill", "2026-05-01", { Sam: 54 }, 0)
    noPar.Players[1].holes = ["1", ...Array(17).fill("3")]
    const [row] = buildPlayerRows({ x: noPar })
    expect(row.averageVsPar).toBeNull()
    expect(row.aces).toBe(1)
  })

  it("is empty without cards", () => {
    expect(buildPlayerRows(undefined)).toEqual([])
  })
})

describe("buildCourseRows", () => {
  it("groups off-season rounds with their course, most played first", () => {
    const rows = buildCourseRows(cards)
    expect(rows.map(row => [row.course, row.rounds])).toEqual([["Oak Hill", 2], ["Pine Ridge", 1]])
    expect(rows[0]).toMatchObject({ players: 2, best: { player: "Sam", vsPar: -4 }, lastPlayed: "2026-05-08" })
  })

  it("measures how hard the course played", () => {
    expect(buildCourseRows({ x: card("Oak Hill", "2026-05-01", { Sam: 54, Pat: 72 }) })[0].strokesPerHole).toBeCloseTo(3.5)
  })
})

it("counts off-season cards", () => {
  expect(countOffSeason(cards)).toBe(1)
})

it("formats scores against par", () => {
  expect([formatVsPar(-3), formatVsPar(0), formatVsPar(2.25)]).toEqual(["-3", "E", "+2.3"])
})

describe("attendance, dates and consistency", () => {
  it("counts league rounds only, and gives the first and last round played", () => {
    const rows = buildPlayerRows(cards)
    // Two league cards: Sam played both, Pat one (their off-season round doesn't count)
    expect(rows.find(row => row.player === "Sam")).toMatchObject({ attendance: 1, firstPlayed: "2026-05-01", lastPlayed: "2026-05-08" })
    expect(rows.find(row => row.player === "Pat")).toMatchObject({ attendance: 0.5, firstPlayed: "2026-05-01", lastPlayed: "2026-05-09" })
  })

  it("needs three scored rounds to rate consistency", () => {
    expect(buildPlayerRows(cards).every(row => row.consistency === null)).toBe(true)
    const many: ScorecardMap = {
      a: card("Oak Hill", "2026-05-01", { Sam: 54 }),
      b: card("Oak Hill", "2026-05-02", { Sam: 56 }),
      c: card("Oak Hill", "2026-05-03", { Sam: 58 }),
    }
    // Scores of 0, +2 and +4 against par
    expect(buildPlayerRows(many)[0].consistency).toBeCloseTo(1.633, 2)
  })
})

describe("doinks by course", () => {
  it("adds up the doinks recorded on each course's cards", () => {
    const withDoinks: ScorecardMap = {
      a: card("Oak Hill", "2026-05-01", { Sam: 54, Pat: 60 }, 54, { doinks: { Sam: 2, Pat: 1 } }),
      b: card("Oak Hill", "2026-05-08", { Sam: 50 }, 54, { doinks: { Sam: 0 } }),
      c: card("Pine Ridge", "2026-05-09", { Pat: 57 }, 54, { doinks: { Pat: 4 } }),
      d: card("Pine Ridge", "2026-05-10", { Pat: 57 }),
    }
    const rows = buildCourseRows(withDoinks)
    expect(rows.find(row => row.course === "Oak Hill")).toMatchObject({ doinks: 3, doinkRounds: 2 })
    expect(rows.find(row => row.course === "Pine Ridge")).toMatchObject({ doinks: 4, doinkRounds: 1 })
  })
})

describe("buildRoundRecords", () => {
  it("finds the best and worst rounds, the biggest win and the busiest card", () => {
    const records = buildRoundRecords(cards)
    expect(records.lowest).toMatchObject({ player: "Sam", value: -4, course: "Oak Hill" })
    expect(records.highest).toMatchObject({ player: "Pat", value: 6 })
    expect(records.biggestMargin).toMatchObject({ player: "Sam", value: 6, date: "2026-05-01" })
    expect(records.largestField).toMatchObject({ value: 2, date: "2026-05-01" })
  })

  it("has nothing without cards", () => {
    expect(buildRoundRecords(undefined)).toEqual({ lowest: null, highest: null, biggestMargin: null, largestField: null })
  })
})

describe("eloRange", () => {
  it("gives the highest and lowest rating on a timeline", () => {
    expect(eloRange([1000, 1012.5, 990])).toEqual({ peak: 1012.5, low: 990 })
    expect(eloRange(undefined)).toBeNull()
  })
})

describe("doinksByPlayer", () => {
  it("matches fund players to their UDisc names through the member list", () => {
    const fund = { k1: { uid: "u1", name: "Samuel Jones", doinks: "3" }, k2: { uid: "u2", name: "Pat", doinks: 5 }, k3: { uid: "gone", name: "Old", doinks: 9 } }
    const members = [{ id: "u1", uDiscDisplayName: "Sam" }, { id: "u2", uDiscDisplayName: "Pat" }]
    expect(doinksByPlayer(fund, members)).toEqual({ sam: 3, pat: 5 })
  })
})
