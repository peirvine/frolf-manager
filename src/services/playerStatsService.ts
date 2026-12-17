import { getLeagueSettings, getScorecards, getELOHistory } from '../firebase';
import { isOffSeasonCard, normalizeCourse, getCardStrokesPerHole } from './statsUtils';
import type { CourseCount, CourseDifficulty, PlayerStats, ScorecardMap } from '../types';

// A round a player was on, with how hard the course played: from the Elo records (Players is { name: elo }) or an
// off-season card (Players is { name: true })
interface PlayerRound {
  Course: string
  strokesPerHole: number
  Players: Record<string, unknown>
}

export const getPlayerStats = async (user: { uDiscDisplayName?: string }, league: string): Promise<PlayerStats> => {
  const leagueSettings = await getLeagueSettings(league)
  const currentSeason = leagueSettings === "error" ? undefined : leagueSettings.currentSeason
  const userName = user.uDiscDisplayName ?? ""

  let mostPlayedCourse: CourseCount[] = []
  let numberOfRounds = 0

  let hardestCourse: CourseDifficulty[] = []
  
  const scorecards = await getScorecards(league, currentSeason)
  if (scorecards !== undefined) {
    mostPlayedCourse = getMostPlayedCourse(userName, scorecards)
    numberOfRounds = getNumberOfRounds(userName, scorecards);
  }

  // Off-season rounds have no Elo record, so their difficulty comes from the scorecard
  const courseStats = await getELOHistory(league, currentSeason)
  const offSeasonRounds = Object.values(scorecards || {})
    .filter(card => isOffSeasonCard(card) && (card.Players || []).some(player => player.player === userName))
    .map((card): { Course: string; strokesPerHole: number | null; Players: Record<string, unknown> } => ({ Course: card.Course, strokesPerHole: getCardStrokesPerHole(card), Players: { [userName]: true } }))
    .filter((round): round is PlayerRound => round.strokesPerHole !== null)
  hardestCourse = getHardestCourse(userName, Object.values(courseStats || {}).map((record): PlayerRound => record).concat(offSeasonRounds))
    
  const stats = { season: currentSeason, numberOfRounds, mostPlayedCourse, hardestCourse }
  return stats
}

const getMostPlayedCourse = (user: string, scorecards: ScorecardMap): CourseCount[] => {
  const courseCount = getCoursePlayedCount(user, scorecards);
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

const getCoursePlayedCount = (user: string, scorecards: ScorecardMap): Record<string, number> => {
  const courseCount: Record<string, number> = {};

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  for (const [key, value] of Object.entries(scorecards)) {
    const course = normalizeCourse(value.Course);

    if (value.Players.some(player => player.player === user)) {
      if (courseCount[course]) {
        courseCount[course]++;
      } else {
        courseCount[course] = 1;
      }
    }
  }

  return courseCount;
}

const getNumberOfRounds = (user: string, scorecards: ScorecardMap): number => {
  let numberOfRounds = 0;

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  for (const [key, value] of Object.entries(scorecards)) {
    if (value.Players.some(player => player.player === user)) {
      numberOfRounds++;
    }
  }

  return numberOfRounds;

}

const getHardestCourse = (user: string, scorecards: PlayerRound[]): CourseDifficulty[] => {
  let highestStrokesPerHole = 0;
  let hardestCourses: CourseDifficulty[] = [];

  for (const value of scorecards) {
    const course = normalizeCourse(value.Course);
    const strokesPerHole = value.strokesPerHole;
    
    if (Object.keys(value.Players).includes(user)) {
      if (strokesPerHole > highestStrokesPerHole) {
        highestStrokesPerHole = strokesPerHole;
        hardestCourses = [{ course, highestStrokesPerHole }];
      } else if (strokesPerHole === highestStrokesPerHole) {
        hardestCourses.push({ course, highestStrokesPerHole });
      }
    }
  }

  return hardestCourses;
}
