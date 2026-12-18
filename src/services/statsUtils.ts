import { getUDiscHoleNames } from './uDiscCsv'
import type { Ace, CardPlayer, StoredCard } from '../types'

// The hat (lowest-rated player on the card wins it) is a MAFTB tradition; no other league tracks or shows it
export const leagueHasHats = (league: string | null | undefined): boolean => league === "maftb"

const OFF_SEASON_PREFIX = /^\(Off-Season\)\s*/

export const isOffSeasonCard = (card: Partial<Pick<StoredCard, "Course" | "isOffSeason">>): boolean => Boolean(card.isOffSeason) || OFF_SEASON_PREFIX.test(card.Course || "")

// Off-season rounds are stored as "(Off-Season) Course Name"; stats treat them as the same course
export const normalizeCourse = (course = ""): string => course.replace(OFF_SEASON_PREFIX, "")

// Off-season rounds never get an eloTracking record, so their difficulty (average strokes per hole across
// everyone on the card) is worked out from the scorecard itself. Returns null if it can't be calculated.
export const getCardStrokesPerHole = (card: { Players?: Array<Pick<CardPlayer, "player" | "total" | "holes">> }): number | null => {
  const players = (card.Players || []).filter(player => player.player !== "Par")
  const parRow = (card.Players || []).find(player => player.player === "Par")
  const holeCount = (parRow?.holes || players[0]?.holes || []).length
  const totals = players.map(player => Number(player.total)).filter(Number.isFinite)
  if (holeCount === 0 || totals.length === 0) return null
  return totals.reduce((sum, total) => sum + total, 0) / totals.length / holeCount
}

// Keeps every entry tied for the highest score (to find the lowest, score with a negative)
export const pickTop = <T>(entries: T[], score: (entry: T) => number): T[] => entries.reduce<T[]>((best, entry) => {
  if (best.length === 0 || score(entry) > score(best[0])) return [entry]
  if (score(entry) === score(best[0])) return [...best, entry]
  return best
}, [])

// "Season 4" -> "Season 3"; null when there's no earlier season to compare with
// Seasons created in the app are plain numbers (1, 2, ...), older leagues use names like "Season 4"
export const getPreviousSeason = (season: string | number | undefined = ""): string | null => {
  const name = String(season ?? "")
  const num = name.match(/\d+$/)
  if (!num || Number(num[0]) <= 1) return null
  return name.substr(0, num.index) + (Number(num[0]) - 1)
}

// A card as the ace finder needs it: just the course, date, hole scores and the pasted export
export type AceCard = Partial<Pick<StoredCard, "Course" | "Date" | "rawUDiscCard">> & { Players?: Array<Pick<CardPlayer, "player" | "holes">> }

// Every hole-in-one by a league member on this season's cards (off-season included), most recent round first
export const getAces = (scorecards: Record<string, AceCard> | AceCard[] | undefined | null, memberNames: string[]): Ace[] => Object.values(scorecards || {})
  .sort((a, b) => timeOf(b.Date) - timeOf(a.Date))
  .flatMap(card => acesOnCard(card).filter(ace => memberNames.some(name => sameName(name, ace.player))))

// Every hole-in-one on one card, by anyone on it
export const acesOnCard = (card: AceCard): Ace[] => {
  const holeNames = getHoleNames(card)
  return (card.Players || []).flatMap(player => (player.holes || [])
    .map((score, index) => ({ player: player.player, course: normalizeCourse(card.Course), hole: holeNames[index] || String(index + 1), date: card.Date ?? "", score }))
    .filter(hole => Number(String(hole.score).trim()) === 1)
    .map(({ score, ...ace }) => ace))
}

// The aces a league keeps beside its scorecards: { season: { cardKey: Ace[] } }, only for cards that have one. It is
// written whenever a card is added, edited or deleted, so finding someone's aces doesn't mean reading every card.
export type AceIndex = Record<string, Record<string, Ace[]>>

// One person's aces from the index, most recent first
export const acesFromIndex = (index: AceIndex | null | undefined, name: string): Ace[] => Object.entries(index || {})
  .flatMap(([season, cards]) => Object.entries(cards || {}).flatMap(([card, aces]) => (aces || []).map(ace => ({ ...ace, season, card }))))
  .filter(ace => sameName(name, ace.player))
  .sort((a, b) => timeOf(b.date) - timeOf(a.date))

// The same, read from the scorecards themselves: { season: { cardKey: card } }
export const acesFromCards = (cards: Record<string, Record<string, AceCard>> | null | undefined, name: string): Ace[] => acesFromIndex(
  Object.fromEntries(Object.entries(cards || {}).map(([season, seasonCards]) => [season, Object.fromEntries(Object.entries(seasonCards || {}).map(([key, card]) => [key, acesOnCard(card)]))])),
  name,
)

// UDisc names sometimes carry stray spaces or different capitalization
const sameName = (a: string, b: string): boolean => String(a).trim().toLowerCase() === String(b).trim().toLowerCase()

// Hole names come from the header row of the pasted UDisc export (PlayerName,CourseName,...,RoundRating,Hole1,Hole2A,...),
// which is only kept in rawUDiscCard. Returns [] if it isn't there, so callers fall back to the hole's position.
export const getHoleNames = (card: { rawUDiscCard?: unknown }): string[] => {
  if (typeof card.rawUDiscCard !== "string") return []
  return getUDiscHoleNames(card.rawUDiscCard).map(name => name.trim().replace(/^Hole\s*/i, ""))
}

// Milliseconds for sorting, or 0 if the date can't be read. Round dates look like "2023-10-20 2104" (UDisc's start
// time), which Date.parse can't read, so they're read here, time included so rounds on the same day stay in order.
// Anything else (like dateAdded, saved with Date().toString()) goes to Date.parse.
export const timeOf = (value: string | undefined | null): number => {
  const match = String(value || "").match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{2})(\d{2}))?/)
  if (match) {
    // A date without a time has no hours or minutes, so those read as 0
    const [, year, month, day, hours, minutes] = match.map(part => Number(part || 0))
    return new Date(year, month - 1, day, hours, minutes).getTime()
  }
  const parsed = Date.parse(String(value))
  return Number.isNaN(parsed) ? 0 : parsed
}
