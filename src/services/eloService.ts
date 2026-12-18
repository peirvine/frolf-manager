/* eslint-disable array-callback-return */
import { writeEloTracking, getCurrentElo, addEloToPlayerV2, getElosOfPlayer, updateCurrentEloV2, getElosOfAllPlayers, setDeltaV2, setEloGraphDataV2, getLeagueMembers, incrementHatCount, setSeasonStats } from "../firebase";
import { weighting, pointPerThrowRef } from "./eloConstants";
import { pickTop, leagueHasHats } from "./statsUtils";
import type { CardPlayer, EloHistories, EloMap, EloSpread, EloStats, EloSwing, ParsedCard, PrettyElo } from "../types";

type Season = string | number | undefined

// What scoring a card gives back
export interface EloResult {
  hatWinners: string[]
}

// What a simulated card gives back: nothing is saved, so the pieces are handed to the caller
export interface EloSimulation extends EloResult {
  prettyElo: PrettyElo
  delta: EloMap
  currentElo: EloMap
}

// Scores a card for the season: false if it couldn't be scored or saved
export function calculateElo(card: ParsedCard, season: Season, league: string): Promise<false | EloResult>
export function calculateElo(card: ParsedCard, season: Season, league: string, simulation: true): Promise<false | EloSimulation>
export function calculateElo(card: ParsedCard, season: Season, league: string, simulation: boolean): Promise<false | EloResult | EloSimulation>
export async function calculateElo(card: ParsedCard, season: Season, league: string, simulation = false): Promise<false | EloResult | EloSimulation> {
  const previousElo = await getCurrentElo(league, season)
  if (previousElo === undefined) return false
  const parLocation = card.playerArray.map((e) => { return e.player; }).indexOf("Par")
  // Copy so callers (e.g. a season rebuild) don't have their data mutated
  const playerArray = [...card.playerArray]
  parLocation === 0 ? playerArray.shift() : playerArray.splice(0, parLocation)
  const playersInLeague = await getPlayers(league)
  const cardHoles = getCardHoles(playerArray)
  const cardAverage = getCardAverage(playerArray, playersInLeague, cardHoles)
  const strokesPerHole = getStrokesPerHole(cardHoles, cardAverage)
  let averageEloOfPlayers = await getAverageEloOFPlayers(playerArray, season, playersInLeague, league, previousElo, cardHoles)

  const pointsPerThrow = calculatePointsPerThrow(strokesPerHole)
  const cardElo = await calculateCardElo(playerArray, playersInLeague, pointsPerThrow, cardAverage, averageEloOfPlayers, cardHoles)

  // Never write NaN to the database (Firebase throws on it); surface the inputs instead
  if (![cardAverage, strokesPerHole, pointsPerThrow, averageEloOfPlayers, ...Object.values(cardElo)].every(Number.isFinite)) {
    console.error("Elo calculation produced an invalid value", {
      course: card.course, date: card.date, cardAverage, strokesPerHole, pointsPerThrow, averageEloOfPlayers, cardElo,
      players: playerArray.map(p => ({ player: p.player, total: p.total, holes: p.holes?.length }))
    })
    return false
  }

  // Adds the most recent ELO to the players history
  if (!simulation) {
    if (!(await updateEloHistory(cardElo, season, league))) return false
  }

  const prettyElo = makeEloPretty(card.course, card.layout, cardAverage, strokesPerHole, pointsPerThrow, averageEloOfPlayers, cardElo)
  if (!simulation) {
    const trackingRes = await writeEloTracking(league, prettyElo, season)
    if (trackingRes.code === "error") return false
  }

// updates current elo of player
  const currentElo = await updateCurrentElos(league, season, simulation, simulation ? cardElo : {})
  if (!currentElo) return false

  const delta = await calculateDelta(league, season, previousElo, currentElo, simulation)
  if (!delta) return false

  const graphRes = await graphData(league, season, card.course, card.date, previousElo, currentElo, simulation)
  if (!graphRes) return false

  if (!simulation) {
    const statsRes = await setSeasonStats(league, season, { ...getEloStats(await getElosOfAllPlayers(season, league)), calculatedAt: Date.now() })
    if (statsRes.code === "error") return false
  }

  const hatWinners = leagueHasHats(league) ? getHatWinners(cardElo, currentElo) : []
  if (simulation) {
    return {prettyElo, delta, currentElo, hatWinners}
  } else {
    return {hatWinners}
  }
}

// The hat goes to the lowest-rated player on the card, using ratings after the card is counted (ties share it)
const getHatWinners = (cardElo: EloMap, currentElo: EloMap): string[] => {
  const names = Object.keys(cardElo)
  if (names.length === 0) return []
  const rating = (name: string) => currentElo[name] === undefined ? 1000 : currentElo[name]
  const lowest = Math.min(...names.map(rating))
  return names.filter(name => rating(name) === lowest)
}

// Elo stats saved with the season each time a card is scored. A player's history is their per-round Elo, newest
// first, ending in the 1000 they were seeded at; the seed isn't a round, so it's left out of all of these.
//  - mostImproved / biggestDrop: the biggest climb (low → later high) or fall (high → later low) in current Elo
//  - mostConsistent / leastConsistent: smallest / largest spread (standard deviation) of per-round Elo
export const getEloStats = (histories: EloHistories | 'null' | undefined | null): Required<Omit<EloStats, "calculatedAt">> => {
  const climbs: EloSwing[] = []
  const drops: EloSwing[] = []
  const spreads: EloSpread[] = []
  for (const [player, history] of Object.entries(typeof histories === "object" && histories ? histories : {})) {
    const timeline = getEloTimeline(history)
    const climb = getBiggestSwing(player, timeline, 1)
    if (climb) climbs.push(climb)
    const drop = getBiggestSwing(player, timeline, -1)
    if (drop) drops.push(drop)

    const rounds = history.slice(0, -1)
    if (rounds.length >= MIN_ROUNDS_FOR_CONSISTENCY) {
      spreads.push({ player, spread: standardDeviation(rounds), rounds: rounds.length })
    }
  }
  return {
    mostImproved: pickTop(climbs, climb => climb.change),
    biggestDrop: pickTop(drops, drop => drop.change),
    mostConsistent: pickTop(spreads, entry => -entry.spread),
    leastConsistent: pickTop(spreads, entry => entry.spread),
  }
}

const MIN_ROUNDS_FOR_CONSISTENCY = 3

// The player's current Elo after each of their rounds, oldest first (replays the weighted average one round at a time)
export const getEloTimeline = (history: number[]): number[] => {
  const oldestFirst = [...history].reverse()
  const timeline: number[] = []
  for (let n = 2; n <= oldestFirst.length; n++) {
    timeline.push(weightedAverage(oldestFirst.slice(0, n).reverse(), weighting.slice(0, n)))
  }
  return timeline
}

// Biggest move from one point to a later one: direction 1 finds climbs, -1 finds drops. change is always positive.
const getBiggestSwing = (player: string, timeline: number[], direction: 1 | -1): EloSwing | null => {
  let from: number | null = null
  let swing: EloSwing | null = null
  for (const elo of timeline) {
    if (from === null || (elo - from) * direction < 0) from = elo
    const change = (elo - from) * direction
    if (change > (swing ? swing.change : 0)) swing = { player, from, to: elo, change }
  }
  return swing
}

const standardDeviation = (values: number[]): number => {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length)
}

// Moves hats from one set of winners to another (used by submit, edit and delete). Players in both sets are untouched.
export const changeHatWinners = async (league: string, oldWinners: string[], newWinners: string[]): Promise<boolean> => {
  if (!leagueHasHats(league)) return true
  for (const player of oldWinners.filter(p => !newWinners.includes(p))) {
    if ((await incrementHatCount(league, player, -1)).code === "error") return false
  }
  for (const player of newWinners.filter(p => !oldWinners.includes(p))) {
    if ((await incrementHatCount(league, player, 1)).code === "error") return false
  }
  return true
}

// The UDisc names of the league's members, read from the league's own players list (each league keeps a copy of
// every member's name, since members can't read each other's accounts)
async function getPlayers (league: string): Promise<Array<string | undefined>> {
  const leaguePlayers = await getLeagueMembers(league)
  return Array.isArray(leaguePlayers) ? leaguePlayers.map(member => member.uDiscDisplayName) : []
}

const holesPlayed = (player: CardPlayer): number => (player.holes || []).filter(hole => Number(hole) > 0).length

// Holes the card was played over: the most anyone played, so a hole everyone skipped doesn't count against them
const getCardHoles = (players: CardPlayer[]): number => Math.max(0, ...players.filter(player => player.player !== "Par").map(holesPlayed))

// A player who left early played fewer holes than the card, so their total isn't comparable with a full round
const finishedRound = (player: CardPlayer, cardHoles: number): boolean => holesPlayed(player) === cardHoles

const getCardAverage = (card: CardPlayer[], playersInLeague: Array<string | undefined>, cardHoles: number): number => {
  let scores = 0
  let numPlayers = card.length
  card.map(player => {
    if (playersInLeague.includes(player.player) && finishedRound(player, cardHoles)) {
      scores += parseInt(String(player.total))
    } else {
      numPlayers--
    } 
  })
  const average = scores / numPlayers
  return average
}

const getStrokesPerHole = (cardHoles: number, average: number): number => {
  return average / cardHoles
}

const currentEloAsync = (season: Season, league: string): Promise<EloMap | undefined> => {
  const elos = getCurrentElo(league, season)
  return elos.then(val => { return val })
}

const getPlayerEloHistory = async (player: string, season: Season, league: string) => {
  return getElosOfPlayer(player, season, league).then(res => { return res })
}

const updateEloHistory = async (cards: EloMap, season: Season, league: string): Promise<boolean> => {
  for (const person in cards) {
    const res = await getPlayerEloHistory(person, season, league)
    let apiObj: { player: string; elo: number[] }
    if (res === 'null') {
      apiObj = {
        player: person,
        elo: [cards[person], 1000]
      }
    } else {
      // A failed read leaves the history alone and reports the card as unscored
      if (res === undefined) return false
      res.unshift(cards[person])
      apiObj = {
        player: person,
        elo: res
      }
    }
    const writeRes = await addEloToPlayerV2(league, apiObj, season)
    if (writeRes.code === "error") return false
  }
  return true
}

const getAverageEloOFPlayers = async (players: CardPlayer[], season: Season, playersInLeague: Array<string | undefined>, league: string, currentElo: EloMap, cardHoles: number): Promise<number> => {
  const elos = currentElo
  if (Object.keys(elos).length === 0) {
    return 1000
  } else {
    let presentPlayers: string[] = []
    players.map(player => {
      if (playersInLeague.includes(player.player) && finishedRound(player, cardHoles)) {
        presentPlayers.push(player.player)
      }
    })
    let sumElo = 0
    presentPlayers.map(player => {
      if (elos[player] === undefined) {
        sumElo += 1000
      } else {
        sumElo += elos[player]
      }
    })
    return sumElo / presentPlayers.length
  }
}

const calculatePointsPerThrow = (strokesPerHole: number): number => {
  const roundedSPH = Math.round(strokesPerHole * 10) / 10
  if (roundedSPH > 5.5) {
    return 6
  } else if (roundedSPH < 2.6) {
    return 10.6
  } else {
    return pointPerThrowRef[roundedSPH]
  }
}

const calculatePlayerElo = (groupAverage: number, playerScore: string | number, pointsPerThrow: number, averageEloOfPlayers: number): number => {
  return ((groupAverage - Number(playerScore)) * pointsPerThrow) + averageEloOfPlayers
}

const calculateCardElo = (players: CardPlayer[], playersInLeague: Array<string | undefined>, pointsPerThrow: number, cardAverage: number, averageEloOfPlayers: number, cardHoles: number): EloMap => {
  let eloArray: EloMap = {}
  players.map(player => {
    if (player.player !== null && playersInLeague.includes(player.player) && finishedRound(player, cardHoles)) {
      const prettyPlayer = player.player
      eloArray[prettyPlayer] = calculatePlayerElo(cardAverage, player.total, pointsPerThrow, averageEloOfPlayers)
    }
  })
  return eloArray
}

const makeEloPretty = (course: string, layout: string, cardAverage: number, strokesPerHole: number, pointsPerThrow: number, averageEloOfPlayers: number, formattedPlayers: EloMap): PrettyElo => {
  return {
    course,
    layout,
    average: cardAverage,
    strokesPerHole,
    pointsPerThrow,
    averageEloOfPlayers,
    players: formattedPlayers,
  }
}

// A simulated round isn't saved to the history, so its card ratings are passed in and counted here instead
const updateCurrentElos = async (league: string, season: Season, simulation = false, simulatedRound: EloMap = {}): Promise<EloMap | false> => {
  let elos = await currentEloAsync(season, league)
  const res = await getElosOfAllPlayers(season, league)
  if (elos === undefined || res === undefined) return false
  // "null" means nobody has a history yet
  const histories: EloHistories = res === "null" ? {} : { ...res }
  if (res === "null") elos = {}
  for (const [person, elo] of Object.entries(simulatedRound)) {
    histories[person] = [elo, ...(histories[person] || [1000])]
  }
  for (const person in histories) {
    elos[person] = weightedAverage(histories[person], weighting.slice(0, histories[person].length))
  }
  if (!simulation) {
    const writeRes = await updateCurrentEloV2(league, season, elos)
    if (writeRes.code === "error") return false
  }
  return elos
}

export const weightedAverage = (nums: number[], weights: number[]): number => {
  const [sum, weightSum] = weights.reduce(
    (acc, w, i) => {
      acc[0] = acc[0] + nums[i] * w;
      acc[1] = acc[1] + w;
      return acc;
    },
    [0, 0]
  );
  return sum / weightSum;
};

const calculateDelta = async (league: string, season: Season, previous: EloMap, updated: EloMap, simulation = false): Promise<EloMap | false> => {
  let deltaObject: EloMap = {}
  for (const player in previous) {
    if (updated[player] === undefined) {
      deltaObject[player] = 0
    } else {
      deltaObject[player] = updated[player] - previous[player]
    }
  }
  if (!simulation) {
    const writeRes = await setDeltaV2(league, season, deltaObject)
    if (writeRes.code === "error") return false
  }
  return deltaObject
}

const graphData = async (league: string, season: Season, course: string, date: string, previous: EloMap, elos: EloMap, simulation = false): Promise<boolean> => {
  let holderElo = previous
  for (let player in elos) {
    holderElo[player] = elos[player]
  }

  if (!simulation) {
    const writeRes = await setEloGraphDataV2(league, season, {course, date, holderElo})
    if (writeRes.code === "error") return false
  }
  return true
}
