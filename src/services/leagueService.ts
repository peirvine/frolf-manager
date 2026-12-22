import { getLeagueMembers, getLeagueSettings, setDeltaV2, updateCurrentEloV2, updateLeagueSettings, resetEloData, resetHatCounts, renameSeasonData } from "../firebase";
import type { EloMap, Result } from "../types";

type Season = string | number | undefined

export interface SeasonResult extends Result {
  season?: string | number
}

// Leagues made from the dashboard used to start on the bare number 1 instead of "Season 1"
export const isNumberedSeason = (season: Season): boolean => /^\d+$/.test(String(season ?? ""))

// Gives a season that's just a number the usual "Season N" name, moving its data. Returns the (new) season name.
export async function nameNumberedSeason ( league: string ): Promise<SeasonResult> {
  const currentSeason = await getCurrentSeason(league)
  if (currentSeason === false) return {code: "error", message: "Could not get current season"}
  if (!isNumberedSeason(currentSeason)) return {code: "success", message: "The season already has a name", season: currentSeason}
  const season = "Season " + currentSeason
  const res = await renameSeasonData(league, String(currentSeason), season)
  return { ...res, season }
}

// Pattern: Update the database, check for error, then move on. This way if you click the button again it'll just overwrite the failed update. Updating the season is last.
export async function startNewSeason ( league: string ): Promise<Result> {
  // Season
  const named = await nameNumberedSeason(league)
  if (named.code === "error") return named
  const currentSeason = named.season
  let newSeason: string
  if (currentSeason === undefined) {
    newSeason = "Season 1"
  } else {
    const name = String(currentSeason)
    const num = name.match(/\d*$/)
    newSeason = name.substr(0, num?.index) + (Number(num?.[0]) + 1)
  }
  

  // Players
  const players = await getPlayers(league)
  
  // Start Updates
  // Current Elo
  const ceRes = await newCurrentElo(league, newSeason, players)
  if (!ceRes) return {code: "error", message: "Could not create a new season in Current Elo"}

  // Elo Delta
  const eloDelta = await newEloDelta(league, newSeason, players)
  if (!eloDelta) return {code: "error", message: "Could not create a new season in Elo Deltas"}

  // Hat counts start over each season
  const hats = await resetHatCounts(league)
  if (hats.code === "error") return {code: "error", message: "Could not reset hat counts"}

  // Season, Last Update
  const season = await updateSeason(league, newSeason)
  if (!season) return {code: "error", message: "Could not create a new season"}

  // Big Success Vibes
  return {code: "success", message: newSeason + " started!"}
}

export async function resetCurrentSeason (league: string, season: Season): Promise<Result> {
  // Players
  const players = await getPlayers(league)
  
  // Start Updates
  // Current Elo
  const ceRes = await newCurrentElo(league, season, players)
  if (!ceRes) return {code: "error", message: "Could not reset Current Elo"}

  // Elo Delta
  const eloDelta = await newEloDelta(league, season, players)
  if (!eloDelta) return {code: "error", message: "Could not reset Elo Deltas"}

  // eloGraphData
  const eloGraphData = await resetEloGraphData(league, season)
  if (eloGraphData.code === "error") return {code: "error", message: "Could not reset Elo Graph Data"}

  // eloTracking
  const eloTracking = await reseteloTracking(league, season)
  if (eloTracking.code === "error") return {code: "error", message: "Could not reset Elo Tracking"}

  // playerEloHistory
  const playerEloHistory = await resetPlayerEloHistory(league, season)
  if (playerEloHistory.code === "error") return {code: "error", message: "Could not reset Player Elo History"}

  // Season stats are recalculated as each card is replayed
  const seasonStats = await resetEloData(league, season, "stats")
  if (seasonStats.code === "error") return {code: "error", message: "Could not reset Season Stats"}

  // Big Success Vibes
  return {code: "success", message: "elo reset!"}

}

async function getCurrentSeason ( league: string ): Promise<Season | false> {
  const info = await getLeagueSettings(league)
  if (info === "error") {
    return false
  }
  return info.currentSeason
}

// The UDisc names of the league's members, read from the league's own players list (each league keeps a copy of
// every member's name, since members can't read each other's accounts)
async function getPlayers (league: string): Promise<Array<string | undefined>> {
  const leaguePlayers = await getLeagueMembers(league)
  return Array.isArray(leaguePlayers) ? leaguePlayers.map(member => member.uDiscDisplayName) : []
}

async function newCurrentElo (league: string, newSeason: Season, players: Array<string | undefined>): Promise<boolean> {
  let eloObj: EloMap = {}
  // eslint-disable-next-line array-callback-return
  players.map(player => {
    eloObj[String(player)] = 1000
  })

  const res = await updateCurrentEloV2(league, newSeason, eloObj, true)
  if (res.code === "success") {
    return true
  } else {
    return false
  }
}

async function newEloDelta (league: string, newSeason: Season, players: Array<string | undefined>): Promise<boolean> {
  let deltaObj: EloMap = {}
  // eslint-disable-next-line array-callback-return
  players.map(player => {
    deltaObj[String(player)] = 0
  })

  const res = await setDeltaV2(league, newSeason, deltaObj, true)
  if (res.code === "success") {
    return true
  } else {
    return false
  }
}

async function updateSeason (league: string, newSeason: string): Promise<boolean> {
  const update = {
    currentSeason: newSeason
  }
  const res = await updateLeagueSettings(league, update)
  if (res.code === "success") {
    return true
  } else {
    return false
  }
}


// just delete the current season object
async function resetEloGraphData (league: string, season: Season): Promise<Result> {
  return await resetEloData(league, season, "eloGraphData")
}

async function reseteloTracking (league: string, season: Season): Promise<Result> {
  return await resetEloData(league, season, "eloTracking")
}

async function resetPlayerEloHistory (league: string, season: Season): Promise<Result> {
  return await resetEloData(league, season, "playerEloHistory")
}
