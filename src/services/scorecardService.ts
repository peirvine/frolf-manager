// import { addScorecardToGoogle } from './googleSheetsService'
import { getLeagueSettings, writeScorecardToDatabase, setCardHatWinners, takeRoundDoinks } from '../firebase'
import { rankingSystemOf } from './bagTagService'
import { calculateElo, changeHatWinners, type EloSimulation } from './eloService'
import { refreshHandicaps, snapshotHandicaps } from './handicapStore'
import { claimRoundDoinks } from './doinkService'
import { combineUDiscCards, getUDiscHoleNames } from './uDiscCsv'
import { getUDiscNameLookup, toMainUDiscName } from './uDiscNames'
import type { CardPlayer, ParsedCard, Result } from '../types'

export interface UDiscDumpOptions {
  handicapsApplied?: boolean
}

// `card` is the pasted export, or a list of exports of the same round (one per player group) to be scored as one card.
// `handicapsApplied`: the export's scores already include the league's handicaps, so the card is saved with that flag
// and the scorecards page doesn't add its own handicapped standings
export function uDiscDump (card: string | string[], league: string | null | undefined, simulation?: false, options?: UDiscDumpOptions): Promise<Result>
export function uDiscDump (card: string | string[], league: string | null | undefined, simulation: true, options?: UDiscDumpOptions): Promise<Result | EloSimulation | false>
export function uDiscDump (card: string | string[], league: string | null | undefined, simulation: boolean, options?: UDiscDumpOptions): Promise<Result | EloSimulation | false>
export async function uDiscDump (card: string | string[], league: string | null | undefined, simulation = false, { handicapsApplied = false }: UDiscDumpOptions = {}): Promise<Result | EloSimulation | false> {
  const settings = await getLeagueSettings(league)
  if (settings === "error") {
    console.error("[uDiscDump] league settings lookup failed for", league)
    return {code: "error", message: "Error, league not found."}
  }
  // Settings only come back for a league that exists
  const leagueId = league as string
  const season = settings.currentSeason
  // Leagues created before the key was fixed stored it as `isPreSeason`
  const isPreseason = Boolean(settings.isPreseason ?? settings.isPreSeason)
  let returnValue: ParsedCard
  let playerArray: CardPlayer[] = []

  try {
    const texts = (Array.isArray(card) ? card : [card]).map(text => String(text ?? ""))
    const { rows, error } = combineUDiscCards(texts)
    if (!rows) {
      const text = texts[0] ?? ""
      if (texts.length > 1) return {code: "error", message: error}
      console.error("[uDiscDump] parseUDiscCsv rejected the pasted text", {
        length: text.length,
        startsWith: JSON.stringify(text.slice(0, 80)),
        startsWithPlayerName: text.trim().startsWith("PlayerName"),
        holeColumns: getUDiscHoleNames(text).length,
        fieldCount: text.split(/[,\r\n]/).length,
        sample: JSON.stringify(text.slice(0, 600)),
      })
      return {code: "error", message: "Error, card input not valid. Paste the full UDisc CSV export, starting with PlayerName."}
    }
    const parRow = rows[0]
    // Members are saved under their main UDisc name, whichever of their names this export used
    const names = await getUDiscNameLookup(leagueId)
    playerArray = rows.map(({ player, total, plusMinus, rating, holes }) => ({ player: toMainUDiscName(names, player), total, plusMinus, rating, holes }))
    const course = parRow.course.replace(/[.#$[\]]/g, '')

    returnValue = {
      course: isPreseason ? "(Off-Season) " + course : course,
      layout: parRow.layout.replace(/[.#$[\]]/g, ''),
      par: parRow.total,
      date: parRow.startDate,
      playerArray,
      rawUDiscCard: texts.join("\n"),
      isOffSeason: isPreseason,
      handicapsApplied: Boolean(handicapsApplied)
    }
  } catch (err) {
    console.error("[uDiscDump] could not parse card input", err)
    return {code: "error", message: "Error, card input not valid." }
  }

  if (validateCard(returnValue)) {
    let response: Result = {code: "success", message: "Card Validated."}
    if (!simulation) {
      // Grabbed before anything is written or rebuilt, so the card keeps the handicaps the round was played with
      if (settings.handicaps) {
        const handicaps = await snapshotHandicaps(leagueId, {
          Date: returnValue.date,
          Par: returnValue.par,
          Players: playerArray.map(({ player, total, holes }) => ({ player, total, holes })),
        })
        if (!handicaps) return {code: "error", message: "Error, could not read the current handicaps. Card not added."}
        returnValue.handicaps = handicaps
      }
      const claim = settings.doinkFund ? await claimRoundDoinks(leagueId, playerArray) : null
      if (claim && Object.keys(claim.doinks).length > 0) returnValue.doinks = claim.doinks
      const written = await writeScorecardToDatabase(leagueId, returnValue, season)
      response = written
      if (written.code === "error") return written
      const cardSaved = true
      // Only once the card holding them is saved, so a failed submit doesn't lose any
      const doinksReset = !claim || Object.keys(claim.taken).length === 0 || (await takeRoundDoinks(leagueId, claim.taken)).code !== "error"
      // Elo is still worked out for bag tag leagues so they can switch back, but they aren't told about it
      const added = rankingSystemOf(settings.rankingSystem) === "bagTag" ? "Card" : "Card and Elo"
      if (!isPreseason) {
        const res = await calculateElo(returnValue, season, leagueId)
        if (res) {
          // Hat winners are saved on the card so an edit or delete can move the hat later
          const hatRes = written.key
            && (await changeHatWinners(leagueId, [], res.hatWinners))
            && (await setCardHatWinners(leagueId, season, written.key, res.hatWinners)).code !== "error"
          response = hatRes
            ? {code: "success", message: `${added} added successfully.`}
            : {code: "error", message: `${added} added, but the hat count could not be updated.`}
        } else {
          response = {code: "error", message: added === "Card" ? "Error, card added, but the rankings could not be updated." : "Error, card added, elo not added."}
        }
      }
      // Rebuilt even if Elo failed: the card is saved, so the stored handicaps would otherwise be out of date
      const handicapRes = cardSaved ? await refreshHandicaps(leagueId, settings) : null
      if (cardSaved && handicapRes && handicapRes.code === "error" && response.code === "success") {
        response = {code: "error", message: response.message + " Handicaps could not be updated."}
      }
      if (!doinksReset && response.code === "success") {
        response = {code: "error", message: response.message + " The round doink counts could not be reset."}
      }
    } else {
      const elo = await calculateElo(returnValue, season, leagueId, true)
      return elo
    }
    
    return response
  } else {
    console.error("[uDiscDump] card failed validation", returnValue)
    return {code: "error", message: "Error, card not valid. Validations failed."}
  }
}

function validateCard(card: ParsedCard): boolean {
  let valid = true

  if (card.course === '') {
    return false
  }
  if (card.playerArray.length === 0) {
    return false
  }

  return valid
}

// A row of the Scoring tab's export, as papaparse reads it: a name, totals and one hole_N column per hole
export type LeagueCsvRow = Record<string, string> & { name?: string; total_score?: string; relative_score?: string }

export interface LeagueRoundData {
  course: string
  layout: string
  parRow: string[]
  playerData: LeagueCsvRow[]
}

export async function uDiscLeagueAdd (data: LeagueRoundData): Promise<Result> {
  const par = getPar(data.parRow)
  const playerArray = formatPlayers(data.playerData)
  const parPlayer = formatPar(data, par)
  playerArray.push(parPlayer)
  const date = formatDate()

  const formattedCard: ParsedCard = {
    course: data.course,
    layout: data.layout,
    date,
    par,
    playerArray,
    rawUDiscCard: data.playerData
  }
  try {
    writeScorecardToDatabase("maftb", formattedCard, undefined)
    calculateElo(formattedCard, undefined, "maftb")
    return {code: "success", message: "Card added successfully."}
  } catch (err) {
    return {code: "error", message: "Error, card not added."}
  }
  
}

function getPar (parRow: string[]): number {
  return parRow.reduce((partialSum, a) => partialSum + parseInt(a), 0)
}

function formatPlayers (playerObject: LeagueCsvRow[]): CardPlayer[] {
  let returnObject: CardPlayer[] = []

  // eslint-disable-next-line array-callback-return
  playerObject.map(player => {
    let tempHoles: string[] = []
    for (const prop in player) {
      if (prop.includes('hole')) {
        tempHoles.push(player[prop])
      }
    }
    let tempPlayer: CardPlayer = {
      player: player.name ?? "",
      total: player.total_score ?? "",
      plusMinus: player.relative_score ?? "",
      rating: '',
      holes: tempHoles
    }
    returnObject.push(tempPlayer)
  })

  return returnObject
}

// The Par row of a Scoring tab card; the league export has always saved its par as a number
function formatPar (data: LeagueRoundData, par: number): CardPlayer {
  return {
    player: "Par",
    total: par,
    plusMinus: "",
    rating: '',
    holes: data.parRow
  }
}

function formatDate(): string {
  const year = new Date().getFullYear()
  const month = new Date().getMonth()
  const day = new Date().getDate()
  const hours = new Date().getHours()
  const min = new Date().getSeconds()

  return year + "-" + month + "-" + day + " " + hours + min
}
