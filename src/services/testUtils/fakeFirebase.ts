// An in-memory stand-in for src/firebase.ts, for service tests. Use it with:
//   jest.mock('../firebase', () => require('./testUtils/fakeFirebase'))
// Data lives in one tree laid out like the Realtime Database, and each function reads and writes the same paths,
// returning what the real one does for missing data ({} / 'null' / "error" / ...). Values are copied on the way in
// and out, and empty lists and objects aren't kept, like a real database. `fail("name")` makes that function behave as if the database call failed.
import { isMember } from '../members'
import { acesOnCard, type AceCard } from '../statsUtils'
import type { StoredHandicaps } from '../../firebase'
import type {
  DoinkPlayer, EloGraphEntry, EloHistories, EloMap, EloStats, EloTrackingRecord, KeyedResult, LeagueInfo, LeagueMember,
  ParsedCard, PrettyElo, Result, ScorecardMap, ScorecardsBySeason, StoredCard,
} from '../../types'

type Tree = Record<string, unknown>
type Season = string | number | undefined

let tree: Tree = {}
let failing = new Set<string>()
let nextId = 1

const clone = <T>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value))

// Firebase doesn't store empty lists or objects; undefined means "remove"
const prune = (value: unknown): unknown => {
  if (value === null || typeof value !== 'object') return value
  const entries = Object.entries(value as Record<string, unknown>).map(([key, child]): [string, unknown] => [key, prune(child)]).filter(([, child]) => child !== undefined)
  if (entries.length === 0) return undefined
  return Array.isArray(value) ? entries.map(([, child]) => child) : Object.fromEntries(entries)
}
const split = (path: string): string[] => path.split('/').filter(Boolean)

// The value at `path`, as the shape the test knows it holds; undefined when there's nothing there
export const read = <T = unknown>(path: string): T => {
  let node: unknown = tree
  for (const part of split(path)) {
    if (node === null || typeof node !== 'object' || !(part in (node as object))) return undefined as T
    node = (node as Record<string, unknown>)[part]
  }
  return clone(node) as T
}

interface Listener {
  path: string
  onData: (value: unknown) => void
  last: string | undefined
}

// Live listeners (see listenToPath); each hears about every write that changes what's at its path
const listeners = new Set<Listener>()
const notifyListeners = () => listeners.forEach(listener => {
  const value = read(listener.path)
  const json = JSON.stringify(value)
  if (json === listener.last) return
  listener.last = json
  listener.onData(value === undefined ? null : value)
})

export const write = (path: string, value: unknown) => {
  writeValue(path, value)
  notifyListeners()
}

const writeValue = (path: string, value: unknown) => {
  const parts = split(path)
  const last = parts.pop() as string
  let node: Record<string, unknown> = tree
  for (const part of parts) {
    if (node[part] === null || typeof node[part] !== 'object') node[part] = {}
    node = node[part] as Record<string, unknown>
  }
  const stored = prune(clone(value))
  if (stored === null || stored === undefined) delete node[last]
  else node[last] = stored
}

// Starts every test from a known database; `data` is the whole tree, e.g. { users: {...}, maftb: { info: {...} } }
export const reset = (data: Tree = {}) => {
  listeners.clear()
  tree = clone(data)
  failing = new Set()
  nextId = 1
}

export const fail = (...names: string[]) => names.forEach(name => failing.add(name))
const failed = (name: string) => failing.has(name)

const ok: Result = { code: "success", message: "" }
const error: Result = { code: "error", message: "Fake failure" }
const writeResult = (name: string, path: string, value: unknown): Promise<Result> => {
  if (failed(name)) return Promise.resolve(error)
  write(path, value)
  return Promise.resolve(ok)
}
const readResult = <T, M, E>(name: string, path: string, missing: M, onError: E): Promise<T | M | E> => {
  if (failed(name)) return Promise.resolve(onError)
  const value = read<T | undefined>(path)
  return Promise.resolve(value === undefined ? missing : value)
}

export const renameSeasonData = (league: string, from: string, to: string): Promise<Result> => {
  if (failed('renameSeasonData')) return Promise.resolve({ code: "error", message: "Fake failure" })
  const nodes = ['scorecards', 'eloTracking', 'playerEloHistory', 'currentElo', 'eloDelta', 'eloGraphData', 'stats']
  const moved = nodes.filter(node => read(`${league}/${node}/${from}`) !== undefined)
  moved.forEach(node => write(`${league}/${node}/${to}`, read(`${league}/${node}/${from}`)))
  write(`${league}/info/currentSeason`, to)
  moved.forEach(node => write(`${league}/${node}/${from}`, null))
  return Promise.resolve({ code: "success", message: `Season renamed to ${to}.` })
}

/****************** Live data ******************/
export const listenToPath = (path: string, onData: (value: unknown) => void, _onError?: (error: Error) => void) => {
  const listener: Listener = { path, onData, last: JSON.stringify(read(path)) }
  listeners.add(listener)
  const value = read(path)
  Promise.resolve().then(() => listeners.has(listener) && onData(value === undefined ? null : value))
  return () => listeners.delete(listener)
}

/****************** Scorecards ******************/
export const writeScorecardToDatabase = (league: string, card: ParsedCard, season: Season): Promise<KeyedResult> => {
  if (failed('writeScorecardToDatabase')) return Promise.resolve({ code: "error", message: "Error, card not added." })
  const id = nextId++
  const key = card.course + " " + card.date + " " + id
  const stored = {
    Course: card.course, Layout: card.layout, Players: card.playerArray, Date: card.date, Par: card.par, id,
    dateAdded: new Date(2026, 0, id).toString(), rawUDiscCard: card.rawUDiscCard, isOffSeason: card.isOffSeason,
    handicapsApplied: Boolean(card.handicapsApplied), ...(card.handicaps ? { handicaps: card.handicaps } : {}),
    ...(card.doinks ? { doinks: card.doinks } : {}),
  }
  write(`${league}/scorecards/${season}/${key}`, stored)
  const aces = acesOnCard(stored as AceCard)
  if (aces.length) write(`${league}/aces/${season}/${key}`, aces)
  return Promise.resolve({ code: "success", message: "Scorecard added successfully.", key })
}
export const getScorecards = (league: string, season: Season) => readResult<ScorecardMap, ScorecardMap, undefined>('getScorecards', `${league}/scorecards/${season}`, {}, undefined)
export const getAllScorecards = (league: string) => readResult<ScorecardsBySeason, ScorecardsBySeason, undefined>('getAllScorecards', `${league}/scorecards`, {}, undefined)
export const getSpecificScorecard = (league: string, season: Season, id: string) => readResult<StoredCard, null, null>('getSpecificScorecard', `${league}/scorecards/${season}/${id}`, null, null)
export const setSpecificScorecard = (league: string, season: Season, id: string, card: StoredCard) => {
  const aces = acesOnCard(card as AceCard)
  write(`${league}/aces/${season}/${id}`, aces.length ? aces : null)
  return writeResult('setSpecificScorecard', `${league}/scorecards/${season}/${id}`, card)
}
export const buildAcesIndex = (league: string, cards: ScorecardsBySeason | null | undefined): Promise<Result> => {
  const index: Record<string, Record<string, unknown>> = {}
  Object.entries(cards || {}).forEach(([season, seasonCards]) => Object.entries(seasonCards || {}).forEach(([key, card]) => {
    const aces = acesOnCard(card as AceCard)
    if (aces.length) index[season] = { ...index[season], [key]: aces }
  }))
  write(`${league}/aces`, Object.keys(index).length ? index : null)
  write(`${league}/acesIndexed`, true)
  return Promise.resolve({ code: "success", message: "Aces saved." })
}
export const deleteSpecificScorecard = (league: string, season: Season, id: string) => {
  write(`${league}/aces/${season}/${id}`, null)
  return writeResult('deleteSpecificScorecard', `${league}/scorecards/${season}/${id}`, null)
}
export const setCardHatWinners = (league: string, season: Season, key: string, winners: string[]) => (
  writeResult('setCardHatWinners', `${league}/scorecards/${season}/${key}/hatWinners`, winners.length ? winners : null)
)

/****************** Handicaps ******************/
export const getStoredHandicaps = (league: string) => readResult<StoredHandicaps, null, null>('getStoredHandicaps', `${league}/handicaps`, null, null)
export const setStoredHandicaps = (league: string, handicaps: StoredHandicaps) => writeResult('setStoredHandicaps', `${league}/handicaps`, handicaps)

/****************** Elo ******************/
export const writeEloTracking = (league: string, elo: PrettyElo, season: Season) => (
  writeResult('writeEloTracking', `${league}/eloTracking/${season}/${elo.course} ${elo.layout} ${nextId++}`, {
    Course: elo.course, Layout: elo.layout, Players: elo.players, cardAverage: elo.average, strokesPerHole: elo.strokesPerHole,
    pointsPerThrow: elo.pointsPerThrow, averageEloOfPlayers: elo.averageEloOfPlayers,
  })
)
export const getELOHistory = (league: string, season: Season) => readResult<Record<string, EloTrackingRecord>, undefined, undefined>('getELOHistory', `${league}/eloTracking/${season}`, undefined, undefined)
export const addEloToPlayerV2 = (league: string, elo: { player: string; elo: number[] }, season: Season) => writeResult('addEloToPlayerV2', `${league}/playerEloHistory/${season}/${elo.player}`, elo.elo)
export const getElosOfPlayer = (player: string, season: Season, league: string) => readResult<number[], 'null', undefined>('getElosOfPlayer', `${league}/playerEloHistory/${season}/${player}`, 'null', undefined)
export const getElosOfAllPlayers = (season: Season, league: string) => readResult<EloHistories, 'null', undefined>('getElosOfAllPlayers', `${league}/playerEloHistory/${season}`, 'null', undefined)
export const getCurrentElo = (league: string, season: Season) => readResult<EloMap, EloMap, undefined>('getCurrentElo', `${league}/currentElo/${season}`, {}, undefined)
export const updateCurrentEloV2 = (league: string, season: Season, elos: EloMap) => writeResult('updateCurrentEloV2', `${league}/currentElo/${season}`, elos)
export const getDelta = (league: string, season: Season) => readResult<EloMap, undefined, undefined>('getDelta', `${league}/eloDelta/${season}`, undefined, undefined)
export const setDeltaV2 = (league: string, season: Season, delta: EloMap) => writeResult('setDeltaV2', `${league}/eloDelta/${season}`, delta)
export const getEloGraphData = (league: string, season: Season) => readResult<Record<string, EloGraphEntry>, undefined, undefined>('getEloGraphData', `${league}/eloGraphData/${season}`, undefined, undefined)
export const setEloGraphDataV2 = (league: string, season: Season, graph: EloGraphEntry) => writeResult('setEloGraphDataV2', `${league}/eloGraphData/${season}/${graph.course} ${nextId++}`, graph)
export const resetEloData = (league: string, season: Season, entry: string) => writeResult('resetEloData', `${league}/${entry}/${season}`, null)
export const getSeasonStats = (league: string, season: Season) => readResult<EloStats, null, null>('getSeasonStats', `${league}/stats/${season}`, null, null)
export const setSeasonStats = (league: string, season: Season, stats: EloStats) => writeResult('setSeasonStats', `${league}/stats/${season}`, stats)

/****************** Hats ******************/
export const getHatCounts = (league: string) => readResult<Record<string, number>, Record<string, number>, Record<string, number>>('getHatCounts', `${league}/hatCount`, {}, {})
export const getHatCount = (league: string, player: string) => readResult<number, number, number>('getHatCount', `${league}/hatCount/${player}`, 0, 0)
export const resetHatCounts = (league: string) => writeResult('resetHatCounts', `${league}/hatCount`, null)
export const incrementHatCount = (league: string, player: string, change = 1) => (
  writeResult('incrementHatCount', `${league}/hatCount/${player}`, Math.max(0, (read<number | undefined>(`${league}/hatCount/${player}`) || 0) + change))
)

/****************** League and users ******************/
export const getLeagueSettings = (league: string | null | undefined) => readResult<LeagueInfo, "error", "error">('getLeagueSettings', `${league}/info`, "error", "error")
export const updateLeagueSettings = (league: string, info: Partial<LeagueInfo>): Promise<Result> => {
  if (failed('updateLeagueSettings')) return Promise.resolve({ code: "error", message: "League Not Updated" })
  write(`${league}/info`, { ...(read<Partial<LeagueInfo> | undefined>(`${league}/info`) || {}), ...info })
  return Promise.resolve({ code: "success", message: "League setting updated successfully!" })
}
export const getLeagueMembers = (league: string): Promise<LeagueMember[] | "error"> => {
  if (failed('getLeagueMembers')) return Promise.resolve("error")
  return Promise.resolve(Object.values(read<Record<string, LeagueMember | null> | undefined>(`${league}/players`) || {}).filter(isMember))
}
export const updateLeagueMembers = (league: string, members: LeagueMember[]) => writeResult('updateLeagueMembers', `${league}/players`, members)
export const getUserDataV2 = (user: { displayName: string | null; uid: string }) => readResult<Record<string, unknown>, undefined, undefined>('getUserDataV2', `users/${user.displayName} ${user.uid}`, undefined, undefined)
export const getDoinkFundPlayers = (league: string) => readResult<Record<string, DoinkPlayer>, undefined, undefined>('getDoinkFundPlayers', `${league}/doinkfund/players`, undefined, undefined)
export const takeRoundDoinks = (league: string, taken: Record<string, number>) => {
  const players = read<Record<string, DoinkPlayer>>(`${league}/doinkfund/players`)
  return writeResult('takeRoundDoinks', `${league}/doinkfund/players`, Object.fromEntries(Object.entries(players).map(([key, player]) => (
    [key, taken[key] ? { ...player, roundDoinks: (player.roundDoinks || 0) - taken[key] } : player]
  ))))
}

/****************** Treasury ******************/
export const addFee = (league: string, fee: unknown) => writeResult('addFee', `${league}/treasury/fees/fee${nextId++}`, fee)
export const deleteFee = (league: string, feeId: string) => writeResult('deleteFee', `${league}/treasury/fees/${feeId}`, null)
export const setFeeAssigned = (league: string, feeId: string, uid: string, assigned: boolean) => (
  writeResult('setFeeAssigned', `${league}/treasury/fees/${feeId}/members/${uid}`, assigned ? { assigned: true } : null)
)
export const setFeePaid = (league: string, feeId: string, uid: string, paidAt: string | null) => (
  writeResult('setFeePaid', `${league}/treasury/fees/${feeId}/members/${uid}/paidAt`, paidAt)
)
export const addDoinkCharge = (league: string, amounts: Record<string, number>, fee: unknown) => {
  const id = `fee${nextId++}`
  writeResult('addDoinkCharge', `${league}/doinkfund/charged/${id}`, amounts)
  return writeResult('addDoinkCharge', `${league}/treasury/fees/${id}`, fee)
}
export const deleteDoinkPayment = (league: string, paymentId: string) => writeResult('deleteDoinkPayment', `${league}/doinkfund/payments/${paymentId}`, null)
export const sendReminders = (league: string, uids: string[]) => (
  uids.map(uid => writeResult('sendReminders', `${league}/treasury/reminders/${uid}`, '2026-06-01T00:00:00.000Z'))[0]
)
export const dismissReminder = (league: string, uid: string) => writeResult('dismissReminder', `${league}/treasury/reminders/${uid}`, null)
export const addCredit = (league: string, credit: unknown) => writeResult('addCredit', `${league}/treasury/credits/credit${nextId++}`, credit)
export const deleteCredit = (league: string, creditId: string) => writeResult('deleteCredit', `${league}/treasury/credits/${creditId}`, null)
export const setCreditPaid = (league: string, creditId: string, paidAt: string | null) => (
  writeResult('setCreditPaid', `${league}/treasury/credits/${creditId}/paidAt`, paidAt)
)
