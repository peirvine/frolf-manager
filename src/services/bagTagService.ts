import { newestRoundFirst } from "./handicapService";
import type { ScorecardMap, StoredCard } from "../types";

// Bag tags: every player holds a numbered tag (1 is the best). Whenever players play a round together they put their
// tags in a pile and hand them back out by finishing order, so the winner takes the lowest number of the group.
// A player's first round gives them the next free number, so new players start at the bottom.

// { uDiscName: tag number }
export type BagTagMap = Record<string, number>

export type RankingSystem = "elo" | "bagTag"

export const DEFAULT_RANKING_SYSTEM: RankingSystem = "elo"

export const rankingSystemOf = (value: unknown): RankingSystem => value === "bagTag" ? "bagTag" : DEFAULT_RANKING_SYSTEM

const holesPlayed = (holes: string[] | undefined): number => (holes || []).filter(hole => Number(hole) > 0).length

// Who played the card, best score first. Someone who left early isn't comparable, so they're left out.
const finishingOrder = (card: StoredCard, isPlayer: (name: string) => boolean): string[] => {
  const players = (card.Players || []).filter(player => player.player !== "Par" && isPlayer(player.player))
  const cardHoles = Math.max(0, ...players.map(player => holesPlayed(player.holes)))
  return players
    .filter(player => holesPlayed(player.holes) === cardHoles && Number.isFinite(Number(player.total)))
    .sort((a, b) => Number(a.total) - Number(b.total))
    .map(player => player.player)
}

// Cards oldest first, so tags change hands in the order the rounds were played. Off-season rounds don't move tags.
const oldestFirst = (cards: ScorecardMap): StoredCard[] => Object.values(cards || {}).filter(card => !card.isOffSeason).sort((a, b) => newestRoundFirst(b, a))

// One round of a player's tag history
export interface BagTagRound {
  course: string
  date: string
  // The tag they held after the round, and the one they brought to it (none for their first round)
  tag: number
  from?: number
}

export interface BagTagReplay {
  tags: BagTagMap
  // Where every tag was before the latest round was played, so the page can show who moved
  previous: BagTagMap
  // Each player's rounds, oldest first
  history: Record<string, BagTagRound[]>
}

// Plays the cards through and returns where every tag ended up, where it was before the latest round, and each
// player's tag round by round. `isPlayer` limits it to people still in the league.
export const replayBagTags = (cards: ScorecardMap, isPlayer: (name: string) => boolean = () => true): BagTagReplay => {
  const tags: BagTagMap = {}
  let previous: BagTagMap = {}
  const history: Record<string, BagTagRound[]> = {}
  for (const card of oldestFirst(cards)) {
    const order = finishingOrder(card, isPlayer)
    if (order.length === 0) continue
    previous = { ...tags }
    const before: BagTagMap = {}
    for (const name of order) {
      if (tags[name] !== undefined) before[name] = tags[name]
      else tags[name] = Object.keys(tags).length + 1
    }
    // Ties keep the order the players held their tags in, so a tied round changes nothing
    const pile = order.map(name => tags[name]).sort((a, b) => a - b)
    const byScore = [...order].sort((a, b) => scoreOf(card, a) - scoreOf(card, b) || tags[a] - tags[b])
    byScore.forEach((name, index) => { tags[name] = pile[index] })
    for (const name of order) {
      history[name] = [...(history[name] || []), { course: card.Course, date: String(card.Date || "").slice(0, 10), tag: tags[name], from: before[name] }]
    }
  }
  return { tags, previous, history }
}

export const calculateBagTags = (cards: ScorecardMap, isPlayer: (name: string) => boolean = () => true): BagTagMap => replayBagTags(cards, isPlayer).tags

const scoreOf = (card: StoredCard, name: string): number => Number((card.Players || []).find(player => player.player === name)?.total)

// The tags in order, tag 1 first
export const sortedBagTags = (tags: BagTagMap): Array<{ player: string; tag: number }> =>
  Object.entries(tags).map(([player, tag]) => ({ player, tag })).sort((a, b) => a.tag - b.tag)

export interface RankingComparisonRow {
  player: string
  eloRank: number
  elo: number
  tagRank: number
  tag: number
  // Places the player is higher in the bag tag order than in the Elo order (negative: lower)
  difference: number
}

// Elo and bag tag rankings side by side, for the players who have both. Ranks count places (1, 2, 3...) among those
// players, so they can be compared even when tag numbers have gaps. Ordered by bag tag.
export const compareRankings = (elo: Record<string, number> | null | undefined, tags: BagTagMap): RankingComparisonRow[] => {
  const shared = Object.keys(tags).filter(player => Number.isFinite(elo?.[player]))
  const eloOrder = [...shared].sort((a, b) => (elo as Record<string, number>)[b] - (elo as Record<string, number>)[a])
  const tagOrder = [...shared].sort((a, b) => tags[a] - tags[b])
  return tagOrder.map((player, index) => {
    const eloRank = eloOrder.indexOf(player) + 1
    return { player, eloRank, elo: (elo as Record<string, number>)[player], tagRank: index + 1, tag: tags[player], difference: eloRank - (index + 1) }
  })
}

export interface BagTagSummary {
  tag: number | null
  // Place in the bag tag order (1 is the lowest tag), and how many players hold one
  rank: number | null
  players: number
  // Places the player's tag moved in their last round (positive: up), or null with no previous tag
  lastChange: number | null
}

// One player's bag tag standing, for the home page
export const summarizeBagTag = (replay: BagTagReplay, player: string | null | undefined): BagTagSummary => {
  const order = sortedBagTags(replay.tags)
  const index = player ? order.findIndex(entry => entry.player === player) : -1
  const rounds = (player && replay.history[player]) || []
  const last = rounds[rounds.length - 1]
  return {
    tag: index >= 0 ? order[index].tag : null,
    rank: index >= 0 ? index + 1 : null,
    players: order.length,
    lastChange: last && last.from !== undefined ? last.from - last.tag : null,
  }
}
