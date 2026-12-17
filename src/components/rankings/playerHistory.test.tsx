/* eslint-disable testing-library/no-node-access -- the stat tiles have no role to find them by */
import { render, screen } from '@testing-library/react'
import PlayerHistory, { getPlayerHistory } from './playerHistory'
import { uDiscDump } from '../../services/scorecardService'
import * as db from '../../services/testUtils/fakeFirebase'
import { leagueData, uDiscCsv } from '../../services/testUtils/fixtures'
import { usePlayerEloHistory, useHatCounts, useFeatures } from '../../context/leagueData'
import type { EloGraphEntry, EloHistories } from '../../types'

jest.mock('../../firebase', () => require('../../services/testUtils/fakeFirebase'))
jest.mock('../../context/leagueData', () => ({ usePlayerEloHistory: jest.fn(), useHatCounts: jest.fn(), useFeatures: jest.fn() }))
// jsdom has no layout, so the chart is stood in for by the points it's given, in order
jest.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: unknown }) => children,
  LineChart: ({ data }: { data: unknown }) => <pre data-testid="chart">{JSON.stringify(data)}</pre>,
  Line: () => null, XAxis: () => null, YAxis: () => null, CartesianGrid: () => null, Tooltip: () => null, Legend: () => null, ReferenceLine: () => null,
}))

const SEASON = "Season 1"

// Scores real rounds, so the graph and history are exactly what the app saves
const playSeason = async (dates: string[]) => {
  const data = leagueData("maftb", ["Alice", "Bob"])
  data.maftb.currentElo = { [SEASON]: { Alice: 1000, Bob: 1000 } }
  db.reset(data)
  for (const [i, date] of Array.from(dates.entries())) await uDiscDump(uDiscCsv({ date, scores: { Alice: i * 3, Bob: 6 } }), "maftb")
  const graph = db.read<Record<string, EloGraphEntry>>(`maftb/eloGraphData/${SEASON}`)
  const histories = db.read<EloHistories>(`maftb/playerEloHistory/${SEASON}`)
  // Saved newest first and ending in the seed; turned around to the order the rounds were scored
  const scored = histories.Alice.slice(0, -1).reverse().map(elo => Math.round(elo * 10) / 10)
  return { graph, histories, scored }
}

describe("getPlayerHistory", () => {
  test("lists rounds oldest first, each with the Elo earned in it", async () => {
    const { graph, histories, scored } = await playSeason(["2026-05-01 1800", "2026-05-08 1800", "2026-05-15 1800"])
    const history = getPlayerHistory(graph, "Alice", histories.Alice)
    expect(history.map(round => round.date)).toEqual(["2026-05-01", "2026-05-08", "2026-05-15"])
    expect(history.map(round => round.roundRating)).toEqual(scored)
  })

  test("matches round ratings when a round was added after a later one", async () => {
    const { graph, histories, scored } = await playSeason(["2026-05-08 1800", "2026-05-01 1800"])
    const history = getPlayerHistory(graph, "Alice", histories.Alice)
    expect(history.map(round => round.roundRating)).toEqual([scored[1], scored[0]])
  })

  test("leaves the round rating out when there's no matching history", async () => {
    const { graph } = await playSeason(["2026-05-01 1800"])
    expect(getPlayerHistory(graph, "Alice")[0].roundRating).toBeUndefined()
  })
})

test("the chart starts at the 1000 seed, which isn't counted as a round", async () => {
  const { graph, histories } = await playSeason(["2026-05-01 1800", "2026-05-08 1800"])
  jest.mocked(usePlayerEloHistory).mockReturnValue({ value: histories, loaded: true } as ReturnType<typeof usePlayerEloHistory>)
  jest.mocked(useHatCounts).mockReturnValue({ value: null, loaded: true } as ReturnType<typeof useHatCounts>)
  jest.mocked(useFeatures).mockReturnValue({ billingEnabled: false, plan: "free", has: () => false } as ReturnType<typeof useFeatures>)
  render(<PlayerHistory player="Alice" eloGraph={graph} league="maftb" onClose={() => {}} />)

  const points = JSON.parse(screen.getByTestId("chart").textContent ?? "[]")
  expect(points.map((point: { date: string }) => point.date)).toEqual(["", "2026-05-01", "2026-05-08"])
  expect(points[0]).toMatchObject({ rating: 1000, roundRating: 1000 })
  expect(screen.getByText("Rounds").nextSibling).toHaveTextContent("2")
  expect(screen.getAllByRole("listitem")).toHaveLength(2)
})
