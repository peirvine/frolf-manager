import { getLeagueSettings, getScorecards, getELOHistory, getCurrentElo, getSeasonStats, getElosOfAllPlayers, getLeagueMembers, getDoinkFundPlayers, getHatCounts } from '../firebase';
import { getEloStats } from './eloService';
import { isOffSeasonCard, normalizeCourse, getCardStrokesPerHole, pickTop, getPreviousSeason, getAces, leagueHasHats } from './statsUtils';
import type { CourseCount, CourseDifficulty, DoinkAverage, DoinkPlayer, EloHistories, EloMap, EloStats, EloSwing, LeagueInfo, LeagueStats, PlayerCount, PlayerElo, RoundDoinks, ScorecardMap, SeasonEndStats } from '../types';

export const getLeagueStats = async (league: string): Promise<LeagueStats> => {
  const settings = await getLeagueSettings(league)
  const leagueSettings: Partial<LeagueInfo> = settings === "error" ? {} : settings
  const currentSeason = leagueSettings.currentSeason

  let mostPlayedCourse: CourseCount[] = []
  let numberOfRounds = 0

  let hardestCourse: CourseDifficulty[] = []
  
  let currentElo: EloMap = {}
  let mostAveragePlayer: PlayerElo[] = []
  let hatCounts: Record<string, number> = {}
  let mostHats: PlayerCount[] = []
  let eloStats: EloStats = {}
  let aces: LeagueStats["aces"] = []
  
  const scorecards = await getScorecards(league, currentSeason)
  if (scorecards !== undefined) {
    mostPlayedCourse = getMostPlayedCourse(scorecards)
    numberOfRounds = Object.keys(scorecards).length;
    // Stored counts, not a tally of the scorecards, so hats an admin entered by hand count too
    if (leagueHasHats(league)) {
      hatCounts = await getHatCounts(league)
      mostHats = getMostHats(hatCounts)
    }
    aces = getAces(scorecards, await getMemberNames(league))
  
    // In-season rounds come from the Elo records; off-season rounds have none, so they're measured from the scorecards
    const courseStats = await getELOHistory(league, currentSeason)
    const rounds: CourseRound[] = Object.values(courseStats || {}).map(record => ({ Course: record.Course, strokesPerHole: record.strokesPerHole })).concat(getOffSeasonRounds(scorecards))
    hardestCourse = getHardestCourse(rounds)
    
    currentElo = (await getCurrentElo(league, currentSeason)) ?? {}
    mostAveragePlayer = getMostAverage(currentElo)

    // Saved when each card is scored; seasons scored before that existed are worked out from the Elo history
    const seasonStats = await getSeasonStats(league, currentSeason)
    eloStats = seasonStats?.calculatedAt ? seasonStats : getEloStats(await getElosOfAllPlayers(currentSeason, league))
  }
  
  
  
  // Only for leagues running a doink fund; doink counts are for the current season
  const doinks = leagueSettings.doinkFund ? getDoinkStats(await getDoinkFundPlayers(league)) : {}

  // Firebase drops empty lists, so any of the saved Elo stats can be missing
  const stats: LeagueStats = {
    season: currentSeason, numberOfRounds, mostPlayedCourse, hardestCourse, mostAveragePlayer, currentElo, hats: leagueHasHats(league), hatCounts, mostHats, aces,
    mostImproved: eloStats.mostImproved || [],
    biggestDrop: eloStats.biggestDrop || [],
    mostConsistent: eloStats.mostConsistent || [],
    leastConsistent: eloStats.leastConsistent || [],
    doinkFund: Boolean(leagueSettings.doinkFund),
    mostDoinks: doinks.mostDoinks || [],
    fewestDoinks: doinks.fewestDoinks || [],
    ...getRoundDoinkStats(leagueSettings.doinkFund ? scorecards : undefined),
  }

  return stats
}

export const getDoinkStats = (players: Record<string, DoinkPlayer> | DoinkPlayer[] | undefined | null): { mostDoinks?: PlayerCount[]; fewestDoinks?: PlayerCount[] } => {
  const counts = Object.values(players || {})
    .filter(player => player && Number.isFinite(Number(player.doinks)))
    .map(player => ({ player: player.name ?? "", count: Number(player.doinks) }))
  return {
    mostDoinks: pickTop(counts, entry => entry.count),
    fewestDoinks: pickTop(counts, entry => -entry.count),
  }
}

// From the doinks saved on this season's cards; cards added before they were tracked have none and aren't counted
export const getRoundDoinkStats = (scorecards: ScorecardMap | undefined): Pick<LeagueStats, "mostDoinksInRound" | "mostDoinksPerRound" | "fewestDoinksPerRound"> => {
  const rounds: RoundDoinks[] = Object.values(scorecards || {}).flatMap(card =>
    Object.entries(card.doinks || {}).map(([player, count]) => ({ player, count: Number(count) || 0, course: card.Course, date: card.Date })))
  const totals: Record<string, { doinks: number; rounds: number }> = {}
  rounds.forEach(({ player, count }) => {
    const total = totals[player] || (totals[player] = { doinks: 0, rounds: 0 })
    total.doinks += count
    total.rounds++
  })
  const averages: DoinkAverage[] = Object.entries(totals).map(([player, total]) => ({ player, average: total.doinks / total.rounds, rounds: total.rounds }))
  return {
    mostDoinksInRound: pickTop(rounds.filter(round => round.count > 0), round => round.count),
    mostDoinksPerRound: pickTop(averages, entry => entry.average),
    fewestDoinksPerRound: pickTop(averages, entry => -entry.average),
  }
}

// UDisc names of league members, used to match them on scorecards, from the league's player list (which keeps a copy
// of each member's name)
export const getMemberNames = async (league: string): Promise<string[]> => {
  const result = await getLeagueMembers(league)
  const members = Object.values(Array.isArray(result) ? result : {})
  return members.map(member => member.uDiscDisplayName).filter((name): name is string => Boolean(name))
}

// Everything in the league stats plus the stats that only make sense once the season is over
export const getSeasonEndStats = async (league: string): Promise<SeasonEndStats> => {
  const stats = await getLeagueStats(league)
  return { ...stats, leastChanged: await getLeastChanged(league, stats.season) }
}

// Whose final Elo moved the least from last season to this one. Only players with rounds in both seasons count,
// since everyone else is still sitting on the 1000 they were seeded at.
const getLeastChanged = async (league: string, season: string | number | undefined): Promise<EloSwing[]> => {
  const previousSeason = getPreviousSeason(season)
  if (!previousSeason) return []

  const [lastElo, thisElo, lastHistory, thisHistory] = await Promise.all([
    getCurrentElo(league, previousSeason),
    getCurrentElo(league, season),
    getElosOfAllPlayers(previousSeason, league),
    getElosOfAllPlayers(season, league),
  ])
  const playedIn = (histories: EloHistories | 'null' | undefined, player: string): boolean => typeof histories === "object" && (histories?.[player]?.length ?? 0) > 1

  const changes = Object.keys(thisElo || {})
    .filter(player => playedIn(lastHistory, player) && playedIn(thisHistory, player) && Number.isFinite(lastElo?.[player]))
    .map((player): EloSwing => {
      const from = (lastElo as EloMap)[player]
      const to = (thisElo as EloMap)[player]
      return { player, from, to, change: Math.abs(to - from) }
    })
  return pickTop(changes, entry => -entry.change)
}

// A round's course and how hard it played, from the Elo records or an off-season card
interface CourseRound {
  Course: string
  strokesPerHole: number
}

const getOffSeasonRounds = (scorecards: ScorecardMap): CourseRound[] => (
  Object.values(scorecards)
    .filter(isOffSeasonCard)
    .map(card => ({ Course: card.Course, strokesPerHole: getCardStrokesPerHole(card) }))
    .filter((round): round is CourseRound => round.strokesPerHole !== null)
)

const getMostPlayedCourse = (scorecards: ScorecardMap): CourseCount[] => {
  const courseCount = getCoursePlayedCount(scorecards);
  let mostPlayedCourse: CourseCount[] = [];
  let maxCount = 0;

  for (const [course, count] of Object.entries(courseCount)) {
    if (count > maxCount) {
      mostPlayedCourse = [{ course, count }];
      maxCount = count;
    } else if (count === maxCount) {
      mostPlayedCourse.push({ course, count });
    }
  }

  return mostPlayedCourse;
}

const getCoursePlayedCount = (scorecards: ScorecardMap): Record<string, number> => {
  const courseCount: Record<string, number> = {};
  
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  for (const [key, value] of Object.entries(scorecards)) {
    const course = normalizeCourse(value.Course);
    
    if (courseCount[course]) {
      courseCount[course]++;
    } else {
      courseCount[course] = 1;
    }
  }
  
  return courseCount;
}

const getHardestCourse = (rounds: CourseRound[]): CourseDifficulty[] => {
  let highestStrokesPerHole = 0;
  let hardestCourses: CourseDifficulty[] = [];

  for (const value of rounds) {
    const course = normalizeCourse(value.Course);
    const strokesPerHole = value.strokesPerHole;

    if (strokesPerHole > highestStrokesPerHole) {
      highestStrokesPerHole = strokesPerHole;
      hardestCourses = [{ course, highestStrokesPerHole }];
    } else if (strokesPerHole === highestStrokesPerHole) {
      hardestCourses.push({ course, highestStrokesPerHole });
    }
  }

  return hardestCourses;
}

const getMostAverage = (currentElo: EloMap): PlayerElo[] => {
  let closestKeys: PlayerElo[] = [];
  let closestValue = Infinity;

  for (const [key, value] of Object.entries(currentElo)) {
    const difference = Math.abs(value - 1000);

    if (difference < closestValue) {
      closestKeys = [{ player: key, elo: value }];
      closestValue = difference;
    } else if (difference === closestValue) {
      closestKeys.push({ player: key, elo: value });
    }
  }

  return closestKeys;
}

const getMostHats = (hatCounts: Record<string, number>): PlayerCount[] => {
  const most = Math.max(0, ...Object.values(hatCounts))
  if (most === 0) return []
  return Object.entries(hatCounts).filter(([, count]) => count === most).map(([player, count]) => ({ player, count }))
}
