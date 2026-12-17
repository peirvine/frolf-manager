// League handicaps: a handicap is a starting score that puts a player's good rounds at about par, so everyone can
// compete on the same card. Like golf's World Handicap System, it averages the best BEST_ROUNDS of a player's most
// recent RECENT_ROUNDS score differentials (strokes over par per hole). Players with fewer rounds count fewer of
// them (see bestCountFor), and one round is enough to get a handicap.
//
// Handicaps are worked out from every season's scorecards, so they carry across seasons. The result is saved to
// the database whenever a card changes (see handicapStore) so pages don't have to redo it.
import type { StoredHandicaps } from '../firebase'
import type { CardPlayer, CurrentHandicapEntry, HandicapEntry, HandicapList, StoredCard } from '../types'

export const RECENT_ROUNDS = 20
export const BEST_ROUNDS = 8
// Bump when the calculation changes, so saved handicaps from the old formula get rebuilt
export const HANDICAP_VERSION = 3

// How many of a player's best differentials count when they have fewer than RECENT_ROUNDS, following the World
// Handicap System's table (3-5 rounds: best 1, 6-8: best 2, ... 19: best 7). WHS needs 3 rounds; here 1 is enough.
export const bestCountFor = (roundCount: number): number => {
  if (roundCount >= RECENT_ROUNDS) return BEST_ROUNDS
  if (roundCount <= 5) return Math.min(roundCount, 1)
  if (roundCount <= 8) return 2
  if (roundCount <= 11) return 3
  if (roundCount <= 14) return 4
  if (roundCount <= 16) return 5
  if (roundCount <= 18) return 6
  return 7
}

// UDisc names sometimes carry stray spaces or different capitalization
export const nameKey = (name: string | undefined | null): string => String(name).trim().toLowerCase()

// Handicaps and handicapped scores read like scores vs par: "-5", "E", "+2"
export const formatHandicap = (value: number): string => value > 0 ? "+" + value : value === 0 ? "E" : String(value)

// Everyone's handicap going into each card, and now (see buildHandicaps)
export type CardHandicaps = Record<string, HandicapEntry>
export interface BuiltHandicaps {
  byCard: Record<string, CardHandicaps>
  current: Record<string, CurrentHandicapEntry>
}

// A player's entry in buildHandicaps' `current`, matched by UDisc name; null if they don't have a handicap
export const currentHandicapFor = (handicaps: BuiltHandicaps | null | undefined, name: string | undefined | null): CurrentHandicapEntry | null => {
  if (!handicaps || !name) return null
  const match = Object.entries(handicaps.current).find(([player]) => nameKey(player) === nameKey(name))
  return match ? match[1] : null
}

// Card dates look like "2023-10-20 2104"; Date.parse can't read the time part, so only the day is used
export const parseCardDate = (date: string | undefined | null): number | null => {
  const match = String(date || "").match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (!match) return null
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

// Orders rounds newest first: by the day on the card, and for rounds on the same day by when they were submitted
// (`dateAdded`, a Date().toString()). Rounds with no readable date go last.
export const newestRoundFirst = (a: Pick<StoredCard, "Date"> & { dateAdded?: string }, b: Pick<StoredCard, "Date"> & { dateAdded?: string }): number => {
  const day = (parseCardDate(b.Date) ?? -Infinity) - (parseCardDate(a.Date) ?? -Infinity)
  if (day !== 0 && !Number.isNaN(day)) return day
  const added = (round: { dateAdded?: string }) => Date.parse(round.dateAdded ?? "") || 0
  return added(b) - added(a)
}

// A card as the handicap calculation needs it: the par and each player's total and hole scores
export interface HandicapCard {
  // The Par row needs no total: its par comes from its holes
  Players?: Array<Pick<CardPlayer, "player" | "holes"> & Partial<Pick<CardPlayer, "total">>>
  Par?: string | number
  Date?: string
  id?: number | string
}

interface CardResult {
  player: string
  overParPerHole: number
}

// Each finished round on a card as a score differential: strokes over par per hole, so 9, 18 and 27 hole layouts
// can be compared.
// Players who skipped a hole are left out: their total would make them look better than they are.
const getCardResults = (card: HandicapCard): CardResult[] => {
  const players = card.Players || []
  const parRow = players.find(player => player.player === "Par")
  const parHoles = (parRow?.holes || []).map(Number)
  const holeCount = parHoles.length
  const par = parHoles.reduce((sum, hole) => sum + hole, 0) || Number(card.Par)
  if (holeCount === 0 || !Number.isFinite(par)) return []

  return players
    .filter(player => player.player !== "Par")
    .filter(player => (player.holes || []).length === holeCount && player.holes.every(hole => Number(hole) > 0))
    .map(player => ({ player: player.player, overParPerHole: (Number(player.total) - par) / holeCount }))
    .filter(result => Number.isFinite(result.overParPerHole))
}

interface RecentRound {
  time: number
  overParPerHole: number
}

// A handicap in whole strokes for a layout with `holeCount` holes, from a player's recent rounds: the average of
// their best differentials. Negative for players who usually shoot over par, so it's added to their score.
export const handicapFor = (recentRounds: RecentRound[], holeCount = 18): number | null => {
  const average = averageDifferential(recentRounds)
  return average === null ? null : handicapForHoles(average, holeCount)
}

// The average of a player's best differentials: strokes over par per hole
const averageDifferential = (recentRounds: RecentRound[]): number | null => {
  if (recentRounds.length === 0) return null
  const best = recentRounds.map(round => round.overParPerHole).sort((a, b) => a - b).slice(0, bestCountFor(recentRounds.length))
  return best.reduce((sum, differential) => sum + differential, 0) / best.length
}

// + 0 turns -0 into 0
const handicapForHoles = (average: number, holeCount: number): number => -Math.round(average * holeCount) + 0

// A buildHandicaps entry's handicap for a layout with `holeCount` holes, the same number a card on that layout gets.
// Entries saved before `overParPerHole` was kept are scaled from their 18 hole handicap.
export const scaledHandicap = (entry: Pick<HandicapEntry, "handicap" | "overParPerHole">, holeCount = 18): number => (
  Number.isFinite(entry.overParPerHole) ? handicapForHoles(entry.overParPerHole as number, holeCount) : -Math.round(-entry.handicap * holeCount / 18) + 0
)

// The rounds that count towards a handicap at `time`: the newest RECENT_ROUNDS before it, from any season
const recentRoundsAt = (rounds: RecentRound[], time: number): RecentRound[] => rounds
  .filter(round => round.time < time)
  .slice(-RECENT_ROUNDS)
  .reverse()

// `recent` is never empty here, so the handicap is always a number
const handicapEntry = (recent: RecentRound[], holeCount: number): HandicapEntry => ({
  handicap: handicapFor(recent, holeCount) ?? 0,
  overParPerHole: averageDifferential(recent) ?? 0,
  rounds: recent.length,
  best: bestCountFor(recent.length),
})

export type AllScorecards = Record<string, Record<string, HandicapCard> | null | undefined> | null | undefined

// Walks every scorecard from every season (getAllScorecards: { season: { key: card } }) in date order.
// Returns:
//  - byCard: { cardId: { playerName: { handicap, rounds, best } } }, each player's handicap going into that round;
//    `rounds` differentials were looked at and the `best` of them averaged. Players without an earlier round have
//    no entry. cardId is card.id, falling back to the database key.
//  - current: { playerName: { handicap (for 18 holes), rounds, best, lastPlayed } } for anyone who has a round.
// Every season's scorecards (getAllScorecards: { season: { key: card } }) oldest first, with their date as `time`
const sortedCards = (allScorecards: AllScorecards): Array<{ card: HandicapCard & { id: number | string }; time: number }> => Object.values(allScorecards || {})
  .flatMap(season => Object.entries(season || {}).map(([key, card]) => ({ ...card, id: card.id || key })))
  .map(card => ({ card, time: parseCardDate(card.Date) }))
  .filter((entry): entry is { card: HandicapCard & { id: number | string }; time: number } => entry.time !== null)
  .sort((a, b) => a.time - b.time)

type History = Record<string, { name: string; rounds: RecentRound[] }>

// nameKey -> { name, rounds: [{ time, overParPerHole }] } oldest first, from every card
const buildHistory = (allScorecards: AllScorecards): History => {
  const history: History = {}
  sortedCards(allScorecards).forEach(({ card, time }) => {
    getCardResults(card).forEach(result => {
      const key = nameKey(result.player)
      history[key] = history[key] || { name: result.player, rounds: [] }
      history[key].rounds.push({ time, overParPerHole: result.overParPerHole })
    })
  })
  return history
}

export const buildHandicaps = (allScorecards: AllScorecards): BuiltHandicaps => {
  const cards = sortedCards(allScorecards)

  // nameKey -> { name, rounds: [{ time, overParPerHole }] } oldest first
  const history: History = {}
  const byCard: Record<string, CardHandicaps> = {}

  cards.forEach(({ card, time }) => {
    const holeCount = (card.Players || []).find(player => player.player === "Par")?.holes?.length || 18
    const handicaps: CardHandicaps = {}
    ;(card.Players || []).filter(player => player.player !== "Par").forEach(player => {
      const recent = recentRoundsAt(history[nameKey(player.player)]?.rounds || [], time)
      if (recent.length > 0) handicaps[player.player] = handicapEntry(recent, holeCount)
    })
    byCard[card.id] = handicaps

    getCardResults(card).forEach(result => {
      const key = nameKey(result.player)
      history[key] = history[key] || { name: result.player, rounds: [] }
      history[key].rounds.push({ time, overParPerHole: result.overParPerHole })
    })
  })

  const current: Record<string, CurrentHandicapEntry> = {}
  Object.values(history).forEach(({ name, rounds }) => {
    const recent = recentRoundsAt(rounds, Infinity)
    if (recent.length > 0) current[name] = { ...handicapEntry(recent, 18), lastPlayed: recent[0].time }
  })

  return { byCard, current }
}

// What's saved to the database. Players are kept in lists, not as keys, because UDisc names can hold characters
// Firebase doesn't allow in keys (like "."). Cards where nobody had a handicap yet aren't saved.
export const toStored = ({ byCard, current }: BuiltHandicaps): StoredHandicaps => ({
  version: HANDICAP_VERSION,
  updatedAt: new Date().toISOString(),
  byCard: Object.fromEntries(Object.entries(byCard)
    .filter(([, players]) => Object.keys(players).length > 0)
    .map(([cardId, players]) => [cardId, Object.entries(players).map(([player, entry]) => ({ player, ...entry }))])),
  current: Object.entries(current).map(([player, entry]) => ({ player, ...entry })),
})

// Back to buildHandicaps' shape; null if nothing is saved or it came from an older formula
export const fromStored = (stored: Partial<StoredHandicaps> | null | undefined): BuiltHandicaps | null => {
  if (!stored || stored.version !== HANDICAP_VERSION) return null
  const byPlayer = <T extends { player: string }>(list: Record<string, T> | T[] | null | undefined): Record<string, Omit<T, "player">> => (
    Object.fromEntries(Object.values(list || {}).map(({ player, ...entry }) => [player, entry]))
  )
  return {
    byCard: Object.fromEntries(Object.entries(stored.byCard || {}).map(([cardId, players]) => [cardId, byPlayer(players)])),
    current: byPlayer((stored.current || []) as Array<CurrentHandicapEntry & { player: string }>),
  }
}

// The handicaps going into a card that isn't saved yet: each player's current handicap, the same ones the rankings
// page shows (from all their saved rounds, whatever the new card's date), scaled to the card's number of holes.
// Same shape as one entry of buildHandicaps' byCard. `card` is in the database's shape ({ Players }).
export const handicapsGoingInto = (allScorecards: AllScorecards, card: HandicapCard): CardHandicaps => {
  const holeCount = (card.Players || []).find(player => player.player === "Par")?.holes?.length || 18
  const history = buildHistory(allScorecards)
  const handicaps: CardHandicaps = {}
  ;(card.Players || []).filter(player => player.player !== "Par").forEach(player => {
    const recent = recentRoundsAt(history[nameKey(player.player)]?.rounds || [], Infinity)
    if (recent.length > 0) handicaps[player.player] = handicapEntry(recent, holeCount)
  })
  return handicaps
}

// A card's own saved handicaps (taken when it was submitted) as a list for the database, and back again. Lists, not
// keys, because UDisc names can hold characters Firebase doesn't allow in keys.
export const toCardHandicaps = (cardHandicaps: CardHandicaps): HandicapList => Object.entries(cardHandicaps).map(([player, entry]) => ({ player, ...entry }))
export const fromCardHandicaps = (list: HandicapList | Record<string, HandicapList[number]> | null | undefined): CardHandicaps => (
  Object.fromEntries(Object.values(list || {}).map(({ player, ...entry }) => [player, entry]))
)

// The handicaps to show for a round: the ones saved on the card when it was submitted, falling back to the
// rebuilt ones (byCard) for older cards
export const handicapsForRound = (round: Pick<StoredCard, "handicaps" | "id">, byCard: Record<string, CardHandicaps> | null | undefined): CardHandicaps | undefined => {
  if (!byCard) return undefined
  return round.handicaps ? fromCardHandicaps(round.handicaps) : (byCard[String(round.id)] || {})
}

export interface HandicapResult {
  start: number
  hasHandicap: boolean
  round: number
  handicapTotal: number
}
export type HandicappedPlayer = CardPlayer & HandicapResult

// The handicapped result for each player on a card, best first. Players without a handicap play from 0.
export const applyHandicaps = <P extends Pick<CardPlayer, "player"> & Partial<Pick<CardPlayer, "total">>>(players: P[], cardHandicaps: Record<string, Pick<HandicapEntry, "handicap"> & Partial<HandicapEntry>> = {}, par: string | number): Array<P & HandicapResult> => players
  .filter(player => player.player !== "Par")
  .map(player => {
    const start = cardHandicaps[player.player]?.handicap ?? 0
    const round = Number(player.total) - Number(par)
    return { ...player, start, hasHandicap: player.player in cardHandicaps, round, handicapTotal: round + start }
  })
  .sort((a, b) => a.handicapTotal - b.handicapTotal)
