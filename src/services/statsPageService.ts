import { acesOnCard, getCardStrokesPerHole, isOffSeasonCard, normalizeCourse, timeOf } from './statsUtils'
import type { DoinkPlayer, LeagueMember, ScorecardMap, StoredCard } from '../types'

// What the /stats page works out from a season's scorecards. Everything else on that page (Elo, handicaps, hats,
// doinks, bag tags) is read from the league's saved data.

export interface PlayerSeasonRow {
  player: string
  rounds: number
  // Average strokes over par per round, or null when none of their cards have a par
  averageVsPar: number | null
  best: { vsPar: number; course: string } | null
  aces: number
  // Share of the season's league (not off-season) rounds they played, 0 to 1; null when there have been none
  attendance: number | null
  firstPlayed: string
  lastPlayed: string
  // How much their score against par varies from round to round (standard deviation); null under 3 scored rounds
  consistency: number | null
}

export interface CourseRow {
  course: string
  rounds: number
  players: number
  // Average strokes per hole across everyone on the card, or null when no card could be measured
  strokesPerHole: number | null
  best: { player: string; vsPar: number } | null
  lastPlayed: string
  // Doinks thrown on this course, from the cards that recorded them, and how many cards those were
  doinks: number
  doinkRounds: number
}

export interface RoundRecord {
  course: string
  date: string
  player?: string
  value: number
}

export interface RoundRecords {
  lowest: RoundRecord | null
  highest: RoundRecord | null
  biggestMargin: RoundRecord | null
  largestField: RoundRecord | null
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const realPlayers = (card: StoredCard) => (card.Players || []).filter(player => player.player !== "Par")
const parOf = (card: StoredCard): number | null => {
  const par = Number(card.Par)
  return Number.isFinite(par) && par > 0 ? par : null
}
const vsPar = (card: StoredCard, total: string | number): number | null => {
  const par = parOf(card)
  const strokes = Number(total)
  return par !== null && Number.isFinite(strokes) ? strokes - par : null
}

const average = (values: number[]): number | null => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
const standardDeviation = (values: number[]): number => {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length)
}

// One row per person (`names`, when given, limits who is counted), most rounds first
export const buildPlayerRows = (cards: ScorecardMap | null | undefined, names?: string[]): PlayerSeasonRow[] => {
  type Working = { player: string; rounds: number; leagueRounds: number; vsPars: number[]; best: PlayerSeasonRow["best"]; aces: number; firstPlayed: string; lastPlayed: string }
  const rows = new Map<string, Working>()
  const known = (name: string) => !names || names.some(member => sameName(member, name))
  const leagueCards = Object.values(cards || {}).filter(card => !isOffSeasonCard(card)).length

  Object.values(cards || {}).forEach(card => {
    realPlayers(card).filter(player => known(player.player)).forEach(player => {
      const key = player.player.trim().toLowerCase()
      const row: Working = rows.get(key) || { player: player.player, rounds: 0, leagueRounds: 0, vsPars: [], best: null, aces: 0, firstPlayed: "", lastPlayed: "" }
      row.rounds++
      if (!isOffSeasonCard(card)) row.leagueRounds++
      if (!row.firstPlayed || timeOf(card.Date) < timeOf(row.firstPlayed)) row.firstPlayed = card.Date
      if (!row.lastPlayed || timeOf(card.Date) > timeOf(row.lastPlayed)) row.lastPlayed = card.Date
      const score = vsPar(card, player.total)
      if (score !== null) {
        row.vsPars.push(score)
        if (!row.best || score < row.best.vsPar) row.best = { vsPar: score, course: normalizeCourse(card.Course) }
      }
      rows.set(key, row)
    })
    acesOnCard(card).filter(ace => known(ace.player)).forEach(ace => {
      const row = rows.get(ace.player.trim().toLowerCase())
      if (row) row.aces++
    })
  })

  return Array.from(rows.values())
    .map(({ vsPars, leagueRounds, ...row }): PlayerSeasonRow => ({
      ...row,
      averageVsPar: average(vsPars),
      attendance: leagueCards > 0 ? leagueRounds / leagueCards : null,
      consistency: vsPars.length >= 3 ? standardDeviation(vsPars) : null,
    }))
    .sort((a, b) => b.rounds - a.rounds || a.player.localeCompare(b.player))
}

// One row per course (off-season rounds count towards the same course), most played first
export const buildCourseRows = (cards: ScorecardMap | null | undefined): CourseRow[] => {
  const rows = new Map<string, { course: string; rounds: number; players: Set<string>; difficulty: number[]; best: CourseRow["best"]; lastPlayed: string; doinks: number; doinkRounds: number }>()

  Object.values(cards || {}).forEach(card => {
    const course = normalizeCourse(card.Course)
    const row = rows.get(course) || { course, rounds: 0, players: new Set<string>(), difficulty: [], best: null, lastPlayed: "", doinks: 0, doinkRounds: 0 }
    row.rounds++
    // Cards from before doinks were tracked have none, and aren't counted
    if (card.doinks) {
      row.doinkRounds++
      row.doinks += Object.values(card.doinks).reduce((sum, count) => sum + (Number(count) || 0), 0)
    }
    realPlayers(card).forEach(player => {
      row.players.add(player.player.trim().toLowerCase())
      const score = vsPar(card, player.total)
      if (score !== null && (!row.best || score < row.best.vsPar)) row.best = { player: player.player, vsPar: score }
    })
    const strokesPerHole = getCardStrokesPerHole(card)
    if (strokesPerHole !== null) row.difficulty.push(strokesPerHole)
    if (!row.lastPlayed || timeOf(card.Date) > timeOf(row.lastPlayed)) row.lastPlayed = card.Date
    rows.set(course, row)
  })

  return Array.from(rows.values())
    .map(({ players, difficulty, ...row }): CourseRow => ({
      ...row,
      players: players.size,
      strokesPerHole: difficulty.length ? difficulty.reduce((sum, value) => sum + value, 0) / difficulty.length : null,
    }))
    .sort((a, b) => b.rounds - a.rounds || a.course.localeCompare(b.course))
}

// How many of the cards were off-season rounds, for the overview
export const countOffSeason = (cards: ScorecardMap | null | undefined): number => Object.values(cards || {}).filter(isOffSeasonCard).length

// "-3", "E", "+2"
export const formatVsPar = (value: number): string => {
  const rounded = Math.round(value * 10) / 10
  return rounded > 0 ? `+${rounded}` : rounded === 0 ? "E" : String(rounded)
}

// The league's best and worst rounds this season, the biggest win, and the busiest card
export const buildRoundRecords = (cards: ScorecardMap | null | undefined): RoundRecords => {
  const records: RoundRecords = { lowest: null, highest: null, biggestMargin: null, largestField: null }

  Object.values(cards || {}).forEach(card => {
    const course = normalizeCourse(card.Course)
    const players = realPlayers(card)

    players.forEach(player => {
      const score = vsPar(card, player.total)
      if (score === null) return
      if (!records.lowest || score < records.lowest.value) records.lowest = { course, date: card.Date, player: player.player, value: score }
      if (!records.highest || score > records.highest.value) records.highest = { course, date: card.Date, player: player.player, value: score }
    })

    const totals = players.map(player => ({ player: player.player, total: Number(player.total) })).filter(entry => Number.isFinite(entry.total)).sort((a, b) => a.total - b.total)
    if (totals.length >= 2) {
      const margin = totals[1].total - totals[0].total
      if (margin > 0 && (!records.biggestMargin || margin > records.biggestMargin.value)) records.biggestMargin = { course, date: card.Date, player: totals[0].player, value: margin }
    }

    if (players.length > 0 && (!records.largestField || players.length > records.largestField.value)) records.largestField = { course, date: card.Date, value: players.length }
  })

  return records
}

// A player's highest and lowest Elo this season, from their Elo after each round (see getEloTimeline), the same
// rating the rankings and Most Improved use. Null before their first round.
export const eloRange = (timeline: number[] | null | undefined): { peak: number; low: number } | null => {
  const ratings = (timeline || []).filter(Number.isFinite)
  return ratings.length ? { peak: Math.max(...ratings), low: Math.min(...ratings) } : null
}

// Each doink fund player's total under their UDisc name (lowercased), since the fund keeps the name on their account
// and not the one on the scorecards. They're matched through the league's player list.
export const doinksByPlayer = (fund: Record<string, DoinkPlayer> | null | undefined, members: LeagueMember[]): Record<string, number> => {
  const names = new Map(members.map(member => [member.id, member.uDiscDisplayName]))
  const totals: Record<string, number> = {}
  Object.values(fund || {}).forEach(player => {
    const name = player && names.get(player.uid)
    if (name) totals[name.trim().toLowerCase()] = (totals[name.trim().toLowerCase()] || 0) + (Number(player.doinks) || 0)
  })
  return totals
}
