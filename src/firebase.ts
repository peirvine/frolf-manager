/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable array-callback-return */

//todo break this file up

import { initializeApp } from "firebase/app";
import { getAnalytics, logEvent } from "firebase/analytics";
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  connectAuthEmulator,
  type User,
} from "firebase/auth";
import { getDatabase, connectDatabaseEmulator, ref, set, child, get, update, push, remove, runTransaction, onValue, type DataSnapshot, increment } from "firebase/database";
import { getFunctions, httpsCallable, connectFunctionsEmulator } from "firebase/functions";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import type {
  AdminLeague, AppUser, BillingStatus, Credit, DoinkExpense, DoinkPayment, DoinkPlayer, Fee, EloGraphEntry, EloHistories, EloMap, EloStats,
  EloTrackingRecord, FeedbackItem, FeedbackKind, FunctionResult, FutureRound, FutureRoundCard, HandicapList, KeyedResult,
  LeagueHistoryEntry, LeagueInfo, LeagueMember, LeagueNames, ListedUser, ParsedCard, PlanId, PrettyElo, Result,
  ScorecardMap, ScorecardsBySeason, SiteSettings, StoredCard, UDiscAliases, UserRecord,
} from "./types";
import { isMember } from "./services/members";
import { acesOnCard, type AceCard } from "./services/statsUtils";

const firebaseConfig = {
  apiKey: process.env.REACT_APP_FIREBASE_API,
  authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.REACT_APP_FIREBASE_PROJECTID,
  storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGINGSENDERID,
  appId: process.env.REACT_APP_FIREBASE_APPID,
  measurementId: process.env.REACT_APP_FIREBASE_MEASUREMENTID,
  databaseURL: process.env.REACT_APP_FIREBASE_DATABASEURL,
};

const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
export const auth = getAuth(app);
const database = getDatabase(app);
const functions = getFunctions(app);

// `npm start` runs with NODE_ENV=development, so local dev uses the Firebase
// emulators instead of production. Set REACT_APP_USE_EMULATOR=false to opt out.
const useEmulator =
  process.env.NODE_ENV === "development" &&
  process.env.REACT_APP_USE_EMULATOR !== "false";

if (useEmulator) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectDatabaseEmulator(database, "127.0.0.1", 9000);
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
} else {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider('6LcVbkMoAAAAAGRpwcBp_iOR5CVzLNVyHawnjdEx'),
    isTokenAutoRefreshEnabled: true // Set to true to allow auto-refresh.
  });
}

// The value at a snapshot, as the shape the path is known to hold
const valueOf = <T>(snapshot: DataSnapshot): T => snapshot.val() as T

// Firebase errors carry a code and message; anything else is described as best it can be
const describeError = (error: unknown): { code?: string; message?: string } => {
  if (error && typeof error === "object") {
    const { code, message } = error as { code?: unknown; message?: unknown }
    return { code: typeof code === "string" ? code : undefined, message: typeof message === "string" ? message : undefined }
  }
  return { message: String(error) }
}

/****************** Auth ******************/
const googleProvider = new GoogleAuthProvider();

export interface SignInResult {
  message: "noActionNeeded" | "needUdisc"
  user: User | null
}

export const signInWithGoogle = async (): Promise<SignInResult | undefined> => {
  let res2: SignInResult | undefined = {message: "noActionNeeded", user: null}
  try {
    const dbRef = ref(getDatabase());
    const res = await signInWithPopup(auth, googleProvider)
    res2 = {message: "noActionNeeded", user: res.user}
    const user = res.user;
    const isUser = await get(child(dbRef, `users/` + res.user.displayName + " " + res.user.uid)).then((snapshot) => {
      if (snapshot.exists()) {
        return true
      } else {
        logEvent(analytics, 'No player found, going through the sign up flow');
        return false
      }
    }).catch((error) => {
      logEvent(analytics, 'No player found there is an error :(', {error: error} );
    });

    if (!isUser) {
      const db = getDatabase();
      res2 = await update(ref(db, 'users/' + res.user.displayName + " " + res.user.uid), {
        uid: user.uid,
        name: user.displayName,
        authProvider: "google",
        email: user.email,
        uDiscDisplayName: '',
      })
      .then((): SignInResult => {
        logEvent(analytics, 'Sign up of user successful');
        return {message: "needUdisc", user: user}
      })
      .catch((error) => {
        logEvent(analytics, 'A user was unable sign up for a league', {error: error} );
        return undefined
      });
    }
  } catch (err) {
    logEvent(analytics, 'A user had an error signing in', {error: err} );
  }
  return res2
}

export const logout = () => {
  return signOut(auth);
};

// Writes keyed by league would otherwise create an `undefined/...` node when the user isn't in a league
const missingLeague = (): Promise<Result> => {
  console.error("[firebase] refusing to write without a league")
  return Promise.resolve({code: "error", message: "You must be in a league to do that."})
}

/****************** Scorecards ******************/
export async function writeScorecardToDatabase(league: string | null | undefined, card: ParsedCard, season: string | number | undefined): Promise<KeyedResult> {
  if (!league || season === undefined || season === null) {
    console.error("[writeScorecardToDatabase] refusing to write without a league and season", { league, season })
    return {code: "error", message: "Error, card not added."}
  }
  const db = getDatabase();
  const id = Math.floor(Math.random() * 100000000)
  const newId = card.course + " " + card.date + " " + Math.floor(Math.random() * 100000000)
  try {
    // set() throws synchronously (not a rejected promise) on invalid data such as undefined values
    const stored = {
      Course: card.course,
      Layout: card.layout,
      Players: card.playerArray,
      Date: card.date,
      Par: card.par,
      id: id,
      dateAdded: new Date().toString(),
      rawUDiscCard: card.rawUDiscCard,
      isOffSeason: card.isOffSeason,
      handicapsApplied: Boolean(card.handicapsApplied),
      // Only leagues with handicaps; undefined values are rejected by set()
      ...(card.handicaps ? { handicaps: card.handicaps } : {}),
      ...(card.doinks ? { doinks: card.doinks } : {})
    }
    // The card and the aces on it are saved together, so the league's list of aces stays in step
    const aces = acesOnCard(stored as AceCard)
    await update(ref(db), {
      [league + '/scorecards/' + season + "/" + newId]: stored,
      ...(aces.length ? { [league + '/aces/' + season + "/" + newId]: aces } : {}),
    })
    return {code: "success", message: "Scorecard added successfully.", key: newId}
  } catch (error) {
    console.error("[writeScorecardToDatabase] failed", { league, season, newId, ...describeError(error) }, error)
    logEvent(analytics, 'A user was unable to add a scorecard', {error: error} );
    return {code: "error", message: "Error, card not added."}
  }
}

// The season's cards; {} when there are none, undefined when they couldn't be read
export const getScorecards = (league: string, season: string | number | undefined): Promise<ScorecardMap | undefined> => {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/scorecards/` + season)).then((snapshot): ScorecardMap | undefined => {
    if (snapshot.exists()) {
      return valueOf<ScorecardMap>(snapshot)
    } else {
      logEvent(analytics, 'No data available')
      return {}
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not fetch scorecards', {error: error} );
    return undefined
  });
}

export const getSpecificScorecard = (league: string, season: string | number, scorecardId: string): Promise<StoredCard | null> => {
  const dbRef = ref(getDatabase());
  const scorecardRef = child(dbRef, `${league}/scorecards/${season}/${scorecardId}`);
  return get(scorecardRef)
    .then((snapshot): StoredCard | null => {
      if (snapshot.exists()) {
        return valueOf<StoredCard>(snapshot);
      } else {
        logEvent(analytics, 'Scorecard not found');
        return null;
      }
    })
    .catch((error) => {
      logEvent(analytics, 'Could not fetch scorecard', { error: error });
      return null;
    });
};

export const setSpecificScorecard = (league: string, season: string | number | undefined, scorecardId: string, scorecard: StoredCard): Promise<Result> => {
  if (!league) return missingLeague()
  const dbRef = ref(getDatabase());
  const scorecardRef = child(dbRef, `${league}/scorecards/${season}/${scorecardId}`);
  const aces = acesOnCard(scorecard as AceCard)
  return update(ref(getDatabase()), {
    [`${league}/scorecards/${season}/${scorecardId}`]: scorecard,
    [`${league}/aces/${season}/${scorecardId}`]: aces.length ? aces : null,
  }).then((): Result => {
    return { code: "success", message: "Scorecard updated successfully." };
  })
  .catch((error): Result => {
    logEvent(analytics, 'A user was unable to update a scorecard', {error: error} );
    return { code: "error", message: "Error, card not updated." };
  });
};

export const deleteSpecificScorecard = (league: string, season: string | number | undefined, scorecardId: string): Promise<Result> => {
  if (!league) return missingLeague()
  const dbRef = ref(getDatabase());
  const scorecardRef = child(dbRef, `${league}/scorecards/${season}/${scorecardId}`);
  return update(ref(getDatabase()), {
    [`${league}/scorecards/${season}/${scorecardId}`]: null,
    [`${league}/aces/${season}/${scorecardId}`]: null,
  }).then((): Result => {
    return { code: "success", message: "Scorecard deleted successfully." };
  })
  .catch((error): Result => {
    logEvent(analytics, 'A user was unable to delete a scorecard', {error: error} );
    return { code: "error", message: "Error, card not deleted." };
  });
}

// Builds a league's list of aces from its scorecards, for leagues that were saved before the list was kept
export async function buildAcesIndex(league: string, cards: ScorecardsBySeason | null | undefined): Promise<Result> {
  if (!league) return missingLeague()
  const index: Record<string, Record<string, unknown>> = {}
  Object.entries(cards || {}).forEach(([season, seasonCards]) => Object.entries(seasonCards || {}).forEach(([key, card]) => {
    const aces = acesOnCard(card as AceCard)
    if (aces.length) index[season] = { ...index[season], [key]: aces }
  }))
  return update(ref(getDatabase()), { [`${league}/aces`]: Object.keys(index).length ? index : null, [`${league}/acesIndexed`]: true })
    .then((): Result => ({ code: "success", message: "Aces saved." }))
    .catch((error): Result => {
      console.error("[buildAcesIndex] failed", { league, ...describeError(error) }, error)
      return { code: "error", message: "Could not save the list of aces." }
    })
}

export const getAllScorecards = (league: string): Promise<ScorecardsBySeason | undefined> => {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/scorecards/`)).then((snapshot): ScorecardsBySeason | undefined => {
    if (snapshot.exists()) {
      return valueOf<ScorecardsBySeason>(snapshot)
    } else {
      logEvent(analytics, 'No data available')
      // Undefined is left for errors, so callers can tell a league with no rounds from a failed read
      return {}
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not fetch scorecards', {error: error} );
    return undefined
  });
}



/****************** Future rounds ******************/
// Rounds an admin sets up ahead of time: members add their cards (kept as the pasted UDisc text, not scored) and
// when the round is locked the cards are scored one by one. Lives at {league}/futureRounds/{id}.
export type NewFutureRound = Pick<FutureRound, "name"> & Partial<Pick<FutureRound, "deadline">>

export async function createFutureRound(league: string | null, round: NewFutureRound): Promise<KeyedResult> {
  if (!league) return missingLeague()
  try {
    const roundRef = push(ref(getDatabase(), league + '/futureRounds'))
    await set(roundRef, { ...round, status: "open", createdAt: Date.now() })
    return {code: "success", message: "Round created.", key: roundRef.key ?? undefined}
  } catch (error) {
    console.error("[createFutureRound] failed", error)
    return {code: "error", message: "Error, round not created."}
  }
}

export async function addCardToFutureRound(league: string | null, roundId: string, card: Omit<FutureRoundCard, "submittedAt">): Promise<Result> {
  if (!league) return missingLeague()
  try {
    const cardRef = push(ref(getDatabase(), league + '/futureRounds/' + roundId + '/cards'))
    await set(cardRef, { ...card, submittedAt: Date.now() })
    return {code: "success", message: "Card added to the round."}
  } catch (error) {
    console.error("[addCardToFutureRound] failed", error)
    return {code: "error", message: "Error, card not added. The round may already be locked."}
  }
}

// Merges `changes` into the round, or into one of its cards when `cardId` is given; null removes a field
export async function updateFutureRound(league: string | null, roundId: string, changes: Partial<FutureRound> | Partial<FutureRoundCard>, cardId?: string): Promise<Result> {
  if (!league) return missingLeague()
  try {
    const path = league + '/futureRounds/' + roundId + (cardId ? '/cards/' + cardId : '')
    await update(ref(getDatabase(), path), changes)
    return {code: "success", message: "Round updated."}
  } catch (error) {
    console.error("[updateFutureRound] failed", error)
    return {code: "error", message: "Error, round not updated."}
  }
}

export async function deleteFutureRound(league: string | null, roundId: string, cardId?: string): Promise<Result> {
  if (!league) return missingLeague()
  try {
    await remove(ref(getDatabase(), league + '/futureRounds/' + roundId + (cardId ? '/cards/' + cardId : '')))
    return {code: "success", message: cardId ? "Card removed." : "Round deleted."}
  } catch (error) {
    console.error("[deleteFutureRound] failed", error)
    return {code: "error", message: "Error, nothing was deleted."}
  }
}

/****************** Handicaps ******************/
// What handicapService saves (see handicapService.toStored)
export interface StoredHandicaps {
  version: number
  updatedAt?: string
  byCard?: Record<string, HandicapList>
  current?: HandicapList
}

// The league's handicaps as worked out by handicapService (see handicapStore), so pages don't rebuild them
export function getStoredHandicaps(league: string): Promise<StoredHandicaps | null> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + '/handicaps')).then((snapshot) => {
    return snapshot.exists() ? valueOf<StoredHandicaps>(snapshot) : null
  }).catch((error) => {
    logEvent(analytics, 'Could not get handicaps', {error: error} );
    return null
  });
}

export function setStoredHandicaps(league: string, handicaps: StoredHandicaps): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  return set(ref(db, league + '/handicaps'), handicaps).then((): Result => {
    return {code: "success", message: ""}
  })
  .catch((error): Result => {
    logEvent(analytics, 'Could not save handicaps', {error: error} );
    return {code: "error", message: "Could not save handicaps"}
  });
}

/****************** ELO ******************/
export function writeEloTracking(league: string, elo: PrettyElo, season: string | number | undefined): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  const id = Math.floor(Math.random() * 100000000)
  const date = new Date().toString();
  return set(ref(db, league + '/eloTracking/' + season + '/' + elo.course + ' ' + elo.layout + ' ' + date + ' ' + id), {
    Course: elo.course,
    Layout: elo.layout,
    Players: elo.players,
    cardAverage: elo.average,
    strokesPerHole: elo.strokesPerHole,
    pointsPerThrow: elo.pointsPerThrow,
    averageEloOfPlayers: elo.averageEloOfPlayers,
    id: id,
    dateAdded: date
  })
  .then((): Result => {
    return {code: "success", message: ""}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to update the ELOs', {error: error} );
    return {code: "error", message: "Could not write Elo tracking"}
  });
}

export function writeEloTrackingV2(league: string, elo: PrettyElo & { id: string | number }, season: string | number) {
  if (!league) return missingLeague()
  const db = getDatabase();
  const id = Math.floor(Math.random() * 100000000)
  set(ref(db, league + '/eloTracking/' + season + '/' + elo.course + " " + elo.layout + " " + new Date().toString() + " " + elo.id), {
    Course: elo.course,
    Layout: elo.layout,
    Players: elo.players,
    cardAverage: elo.average,
    strokesPerHole: elo.strokesPerHole,
    pointsPerThrow: elo.pointsPerThrow,
    averageEloOfPlayers: elo.averageEloOfPlayers,
    id: id,
    dateAdded: new Date().toString()
  })
  .then(() => {
  })
  .catch((error) => {
    logEvent(analytics, 'The system failed to update the ELOs', {error: error} );
  });
}

export interface PlayerEloHistory {
  player: string
  elo: number[]
}

export function addEloToPlayer(league: string, elo: PlayerEloHistory) {
  if (!league) return missingLeague()
  const db = getDatabase();
  const year = new Date().getFullYear();
  set(ref(db, league + '/playerEloHistory/' + year + '/' + elo.player), elo.elo)
  .then(() => {
  })
  .catch((error) => {
    logEvent(analytics, 'The system failed to update the ELOs', {error: error} );
  });
}

export function addEloToPlayerV2(league: string, elo: PlayerEloHistory, season: string | number | undefined): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return set(ref(db, league + '/playerEloHistory/' + season + '/' + elo.player), elo.elo)
  .then((): Result => {
    return {code: "success", message: ""}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to update the ELOs', {error: error} );
    return {code: "error", message: "Could not update player Elo history"}
  });
}

// A player's Elo history, newest first; 'null' when they have none yet, undefined when it couldn't be read
export function getElosOfPlayer(player: string, season: string | number | undefined, league: string): Promise<number[] | 'null' | undefined> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/playerEloHistory/` + season + '/' + player)).then((snapshot): number[] | 'null' => {
    if (snapshot.exists()) {
      return valueOf<number[]>(snapshot)
    } else {
      logEvent(analytics, 'No elo of signle player found, though there is not an error', {player: player});
      return 'null'
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not fetch elo', {error: error} );
    return undefined
  });
}

export function getElosOfPlayerV2(player: string, league: string, season: string | number) {
  return getElosOfPlayer(player, season, league)
}

export function getElosOfAllPlayers(season: string | number | undefined, league: string): Promise<EloHistories | 'null' | undefined> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/playerEloHistory/` + season)).then((snapshot): EloHistories | 'null' => {
    if (snapshot.exists()) {
      return valueOf<EloHistories>(snapshot)
    } else {
      logEvent(analytics, 'No elos found, though there is not an error');
      return 'null'
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not fetch elo', {error: error} );
    return undefined
  });
}

export function getELOHistory (league: string, season: string | number | undefined): Promise<Record<string, EloTrackingRecord> | undefined> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/eloTracking/`+ season)).then((snapshot): Record<string, EloTrackingRecord> | undefined => {
    if (snapshot.exists()) {
      return valueOf<Record<string, EloTrackingRecord>>(snapshot)
    } else {
      logEvent(analytics, 'No elo history data available')
      return undefined
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not fetch elo', {error: error} );
    return undefined
  });
}

// Everyone's current rating; {} when the season has none yet, undefined when it couldn't be read
export function getCurrentElo (league: string, season: string | number | undefined): Promise<EloMap | undefined> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/currentElo/` + season)).then((snapshot): EloMap | undefined => {
    if (snapshot.exists()) {
      return valueOf<EloMap>(snapshot)
    } else {
      logEvent(analytics, 'no current elo data available')
      return {}
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not fetch elo', {error: error} );
    return undefined
  });
}

// Scoring a card adds to what's there; `replace` (starting or resetting a season, admins only) drops everything else
export function updateCurrentEloV2(league: string, season: string | number | undefined, eloArray: EloMap, replace = false): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  return (replace ? set : update)(ref(db, league + '/currentElo/' + season), eloArray).then((): Result => {
    // Data saved successfully!
    return {code: "success", message: ""}
  })
  .catch((error): Result => {
    logEvent(analytics, 'Could write to current ELO', {error: error} );
    return {code: "error", message: "Could not create a new season in Current Elo"}
  });
}

export function setCardHatWinners(league: string, season: string | number | undefined, key: string, hatWinners: string[]): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  return set(ref(db, league + '/scorecards/' + season + "/" + key + '/hatWinners'), hatWinners.length ? hatWinners : null).then((): Result => {
    return {code: "success", message: ""}
  })
  .catch((error): Result => {
    logEvent(analytics, 'Could not save hat winners', {error: error} );
    return {code: "error", message: "Could not save hat winners"}
  });
}

// Season stats worked out as cards are scored (e.g. most improved player)
export function getSeasonStats(league: string, season: string | number | undefined): Promise<EloStats | null> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + '/stats/' + season)).then((snapshot) => {
    return snapshot.exists() ? valueOf<EloStats>(snapshot) : null
  }).catch((error) => {
    logEvent(analytics, 'Could not get season stats', {error: error} );
    return null
  });
}

export function setSeasonStats(league: string, season: string | number | undefined, stats: EloStats): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  return set(ref(db, league + '/stats/' + season), stats).then((): Result => {
    return {code: "success", message: ""}
  })
  .catch((error): Result => {
    logEvent(analytics, 'Could not save season stats', {error: error} );
    return {code: "error", message: "Could not save season stats"}
  });
}

export function resetHatCounts(league: string): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  return set(ref(db, league + '/hatCount'), null).then((): Result => {
    return {code: "success", message: ""}
  })
  .catch((error): Result => {
    logEvent(analytics, 'Could not reset hat counts', {error: error} );
    return {code: "error", message: "Could not reset hat counts"}
  });
}

// Every player's hat count this season ({ uDiscName: count }); the source of truth for hat stats
export function getHatCounts(league: string): Promise<Record<string, number>> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + '/hatCount')).then((snapshot) => {
    return snapshot.exists() ? valueOf<Record<string, number>>(snapshot) : {}
  }).catch((error) => {
    logEvent(analytics, 'Could not get hat counts', {error: error} );
    return {}
  });
}

export function getHatCount(league: string, player: string): Promise<number> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + '/hatCount/' + player)).then((snapshot) => {
    return snapshot.exists() ? valueOf<number>(snapshot) : 0
  }).catch((error) => {
    logEvent(analytics, 'Could not get hat count', {error: error} );
    return 0
  });
}

export function incrementHatCount(league: string, player: string, change = 1): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  return runTransaction(ref(db, league + '/hatCount/' + player), (count: number | null) => Math.max(0, (count || 0) + change)).then((): Result => {
    return {code: "success", message: ""}
  })
  .catch((error): Result => {
    logEvent(analytics, 'Could not increment hat count', {error: error} );
    return {code: "error", message: "Could not update hat count"}
  });
}

export function getDelta (league: string, season: string | number | undefined): Promise<EloMap | undefined> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/eloDelta/` + season)).then((snapshot): EloMap | undefined => {
    if (snapshot.exists()) {
      return valueOf<EloMap>(snapshot)
    } else {
      logEvent(analytics, 'no delta data available')
      return undefined
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not fetch elo delta', {error: error} );
    return undefined
  });
}

export function setDeltaV2(league: string, season: string | number | undefined, deltaObject: EloMap, replace = false): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return (replace ? set : update)(ref(db, league + '/eloDelta/' + season ), deltaObject)
  .then((): Result => {
    return {code: "success", message: ""}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to update the ELO delta', {error: error} );
    return {code: "error", message: "Could not create a new season in Elo Delta"}
  });
}

export function setEloGraphDataV2(league: string, season: string | number | undefined, graphObj: EloGraphEntry): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  const now = new Date().toString()
  const randomInt = Math.floor(Math.random() * 1000000);
  return set(ref(db, league + '/eloGraphData/' + season + '/' + graphObj.course + ' ' + now + ' ' + randomInt), graphObj)
  .then((): Result => {
    return {code: "success", message: ""}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to update the ELO graph', {error: error} );
    return {code: "error", message: "Could not create a new season in Elo Graph Delta"}
  });
}

export function getEloGraphData(league: string, season: string | number | undefined): Promise<Record<string, EloGraphEntry> | undefined> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/eloGraphData/` + season)).then((snapshot): Record<string, EloGraphEntry> | undefined => {
    if (snapshot.exists()) {
      return valueOf<Record<string, EloGraphEntry>>(snapshot)
    } else {
      logEvent(analytics, 'no elo graph data available')
      return undefined
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not fetch elo delta', {error: error} );
    return undefined
  });
}


// Everything a league keeps per season, under {league}/{node}/{season}
const SEASON_NODES = ['scorecards', 'aces', 'eloTracking', 'playerEloHistory', 'currentElo', 'eloDelta', 'eloGraphData', 'stats']

// Renames a season: copies each node's data to the new name, points the league at it, and only then deletes the old
// copies, so a failure part way leaves the old data intact and running it again finishes the job.
export async function renameSeasonData(league: string, from: string, to: string): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  try {
    const moved: string[] = []
    for (const node of SEASON_NODES) {
      const snapshot = await get(ref(db, `${league}/${node}/${from}`))
      if (!snapshot.exists()) continue
      await set(ref(db, `${league}/${node}/${to}`), snapshot.val())
      moved.push(node)
    }
    await set(ref(db, `${league}/info/currentSeason`), to)
    await Promise.all(moved.map(node => remove(ref(db, `${league}/${node}/${from}`))))
    return { code: "success", message: `Season renamed to ${to}.` }
  } catch (error) {
    logEvent(analytics, 'A user was unable to rename a season', {error: error} );
    return { code: "error", message: "Could not rename the season. Nothing was deleted, so you can try again." }
  }
}

export type EloDataNode = "eloGraphData" | "eloTracking" | "playerEloHistory" | "stats"

export function resetEloData(league: string, season: string | number | undefined, dbEntry: EloDataNode): Promise<Result> {
  if (!league) return missingLeague()
  const dbRef = ref(getDatabase());
  const scorecardRef = child(dbRef, `${league}/${dbEntry}/${season}`);
  return remove(scorecardRef).then((): Result => {
    return { code: "success", message: `${dbEntry} reset successfully.` };
  })
  .catch((error): Result => {
    logEvent(analytics, 'A user was unable to reset elo data', {error: error} );
    return { code: "error", message: `Error ${dbEntry} reset was not successful.` };
  });
}

/****************** Player Dashboard ******************/
export const getLeagueNames = (): Promise<LeagueNames | undefined> => {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, `leagueIndex/`)).then((snapshot): LeagueNames | undefined => {
    if (snapshot.exists()) {
      return valueOf<LeagueNames>(snapshot)
    } else {
      logEvent(analytics, 'No league name data available');
      return undefined
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not fetch league data', {error: error} );
    return undefined
  });
}

// Streams a path: `onData` gets the current value (null if there's nothing there) now and again on every change.
// Returns the function that stops listening. The data is downloaded once; after that only changes are sent.
export const listenToPath = (path: string, onData: (value: unknown) => void, onError?: (error: Error) => void) => (
  onValue(ref(getDatabase(), path), snapshot => onData(snapshot.exists() ? snapshot.val() : null), error => {
    logEvent(analytics, 'Could not listen to ' + path, {error: error} );
    onError && onError(error)
  })
)

// Only real members: entries deleted by hand (e.g. in the Firebase console) can leave empty slots in the list
export function getLeagueMembers ( league: string ): Promise<LeagueMember[] | "error"> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/players/`)).then((snapshot): LeagueMember[] => {
    if (snapshot.exists()) {
      return Object.values(valueOf<Record<string, LeagueMember | null> | null>(snapshot) || {}).filter(isMember)
    } else {
      logEvent(analytics, 'No league member data available')
      return []
    }
  }).catch((error): "error" => {
    console.error("[getLeagueMembers] read failed", { league, ...describeError(error) }, error)
    logEvent(analytics, 'Could not league members', {error: error} );
    return "error"
  });
}

export interface DoinkFundSetup {
  id: string
  doinkObj: { players: DoinkPlayer[]; expenses: DoinkExpense[]; maxDoink: number | string }
}

export function initDoinkFund (league: DoinkFundSetup): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  return set(ref(db, league.id + '/doinkfund/'), league.doinkObj)
    .then((): Result => {
      return {code: "success", message: "Doink Fund Initialized"}
    })
    .catch((error): Result => {
      logEvent(analytics, `The system failed to add a doink fund`, {error: error} );
      return {code: "error", message: "Doinkfund Not Created"}
    });
}

export function resetDoinkFund (league: DoinkFundSetup): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  return set(ref(db, league.id + '/doinkfund/'), league.doinkObj)
    .then((): Result => {
      return {code: "success", message: "Doink Fund Reset to 0"}
    })
    .catch((error): Result => {
      logEvent(analytics, `The system failed to add a doink fund`, {error: error} );
      return {code: "error", message: "Doinkfund Not Reset"}
    });
}

export function joinDoinkFund (league: string, users: DoinkPlayer[]): Promise<Result> {
  if (!league) return Promise.resolve({code: "error", message: "No league selected"})
  const db = getDatabase()
  return set(ref(db, league + '/doinkfund/players'), users)
    .then((): Result => {
      return {code: "success", message: "Doink Fund updated"}
    })
    .catch((error): Result => {
      logEvent(analytics, `The system failed to add a doink fund`, {error: error} );
      return {code: "error", message: "Doinkfund Not Reset"}
    });
}

export type JoinDoinkResult = Result & { variant?: "error" }

export function joinDoinkFundV2 (league: string | null, user: DoinkPlayer): Promise<JoinDoinkResult> {
  if (!league) return Promise.resolve({code: "error", variant: "error", message: "You must be in a league to join the doink fund"})
  const db = getDatabase()
  return push(ref(db, league + '/doinkfund/players/'), user)
    .then((): Result => {
      return {code: "success", message: "Doink user added"}
    })
    .catch((error): Result => {
      logEvent(analytics, `The system failed to add a doink user`, {error: error} );
      return {code: "error", message: "User not added to doink fund"}
    });
}


/**************** league Settings Page ****************/
// A league's settings, or "error" if there are none or they couldn't be read
export function getLeagueSettings (league: string | null | undefined): Promise<LeagueInfo | "error"> {
  if (!league) return Promise.resolve("error")
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/info/`)).then((snapshot): LeagueInfo | "error" => {
    if (snapshot.exists()) {
      return valueOf<LeagueInfo>(snapshot)
    } else {
      console.error("[getLeagueSettings] no data at " + league + "/info/ (is the emulator database empty / seeded?)")
      logEvent(analytics, 'No league member data available')
      return "error"
    }
  }).catch((error): "error" => {
    console.error("[getLeagueSettings] read failed", { league, ...describeError(error) }, error)
    logEvent(analytics, 'Could not league members', {error: error} );
    return "error"
  });
}

// Fields of a league's info that only the Cloud Functions write (billing and suspension); the database refuses a write
// that includes them, so they're left out of anything saved from a copy of the whole info
const SERVER_INFO_FIELDS = ['plan', 'planSource', 'billingSummary', 'suspended']

export function updateLeagueSettings (league: string, info: Partial<LeagueInfo>): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  const allowed = Object.fromEntries(Object.entries(info || {}).filter(([key]) => !SERVER_INFO_FIELDS.includes(key)))
  return update(ref(db, league + '/info'), allowed)
  .then((): Result => {
    return {code: "success", message: "League setting updated successfully!"}
  })
  .catch((error): Result => {
    logEvent(analytics, "Error updating your league settings", {error: error} );
    return {code: "error", message: "League Not Updated"}
  });
}

export function updateLeaguePlayers (league: string, players: LeagueMember[]) {

}

export function updateDoinkSettings (league: string, doinkLimit: number | string): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  return update(ref(db, league + '/doinkfund'), {maxDoink: doinkLimit})
  .then((): Result => {
    return {code: "success", message: "Doinkfund settings updated successfully!"}
  })
  .catch((error): Result => {
    logEvent(analytics, "Error updating your Doinkfund settings", {error: error} );
    return {code: "error", message: "Doinkfund Not Updated"}
  });
}

export function getDoinkSettings (league: string): Promise<number | string | undefined> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/doinkfund/maxDoink`)).then((snapshot): number | string | undefined => {
    if (snapshot.exists()) {
      return valueOf<number | string>(snapshot)
    } else {
      logEvent(analytics, 'No league member data available')
      return undefined
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not league members', {error: error} );
    return undefined
  });
}

export function addDoinkExpense (league: string, expense: DoinkExpense): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return push(ref(db, league + '/doinkfund/expenses'), expense)
  .then((): Result => {
    return {code: "success", message: "Doinkfund expense added"}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to update the ELO graph', {error: error} );
    return {code: "error", message: "Doinkfund expense was not added"}
  });
}

export function getDoinkExpenses (league: string): Promise<Record<string, DoinkExpense> | undefined> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/doinkfund/expenses`)).then((snapshot): Record<string, DoinkExpense> | undefined => {
    if (snapshot.exists()) {
      return valueOf<Record<string, DoinkExpense>>(snapshot)
    } else {
      logEvent(analytics, 'No league member data available')
      return undefined
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not league members', {error: error} );
    return undefined
  });
}

export function deleteDoinkExpense (league: string, expense: string): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return remove(ref(db, league + '/doinkfund/expenses/' + expense))
  .then((): Result => {
    return {code: "success", message: "Doinkfund expense removed"}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to remove the expense', {error: error} );
    return {code: "error", message: "Doinkfund expense was not removed"}
  });
}

export function editDoinkExpense (league: string, expense: string, expenseObj: Partial<DoinkExpense>): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return update(ref(db, league + '/doinkfund/expenses/' + expense), expenseObj)
  .then((): Result => {
    return {code: "success", message: "Doinkfund expense edited"}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to update the expense', {error: error} );
    return {code: "error", message: "Doinkfund expense was not removed"}
  });
}

export function getDoinkFundPlayers (league: string): Promise<Record<string, DoinkPlayer> | undefined> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/doinkfund/players`)).then((snapshot): Record<string, DoinkPlayer> | undefined => {
    if (snapshot.exists()) {
      return valueOf<Record<string, DoinkPlayer>>(snapshot)
    } else {
      logEvent(analytics, 'No league member data available')
      return undefined
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not league members', {error: error} );
    return undefined
  });
}

export function updateDoinkBalanceV2 (league: string, player: Record<string, DoinkPlayer> | DoinkPlayer[]): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return set(ref(db, league + '/doinkfund/players/'), player)
  .then((): Result => {
    return {code: "success", message: "Doink added"}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to update the expense', {error: error} );
    return {code: "error", message: "Doinkfund expense was not removed"}
  });
}

export interface DoinkEventParams {
  league: string
  action: "add" | "remove"
  new_balance: number
  admin_edit: boolean
}

export function logDoinkEvent (params: DoinkEventParams) {
  logEvent(analytics, 'doink_updated', params)
}

// `roundChange` moves the count for the player's next round along with their season total
export function updateDoinkBalanceV3 (league: string, player: string, newBalance: number, roundChange = 0): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return update(ref(db, league + '/doinkfund/players/' + player), {doinks: newBalance, ...(roundChange ? {roundDoinks: increment(roundChange)} : {})})
  .then((): Result => {
    return {code: "success", message: "Doink added"}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to update the expense', {error: error} );
    return {code: "error", message: "Doinkfund expense was not removed"}
  });
}

/****************** League Dashboard ******************/
export function setLeagueHistory (league: string, season: string | number | undefined, historyObj: LeagueHistoryEntry): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return set(ref(db, league + '/info/leagueHistory/' + season), historyObj)
  .then((): Result => {
    return {code: "success", message: "League history added"}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to update the league history', {error: error} );
    return {code: "error", message: "League history was not added"}
  });
}

export function getLeagueHistory(league: string): Promise<Record<string, LeagueHistoryEntry> | null> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + '/info/leagueHistory')).then((snapshot): Record<string, LeagueHistoryEntry> | null => {
    if (snapshot.exists()) {
      return valueOf<Record<string, LeagueHistoryEntry>>(snapshot);
    } else {
      logEvent(analytics, 'No league history available');
      return null
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not get league history', { error: error });
    return null;
  });
}

export function updateLeagueHistory(league: string, season: string, historyObj: Partial<LeagueHistoryEntry>): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return update(ref(db, `${league}/info/leagueHistory/${season}`), historyObj)
    .then((): Result => {
      return { code: "success", message: "League history updated" };
    })
    .catch((error): Result => {
      logEvent(analytics, 'The system failed to update the league history', { error: error });
      return { code: "error", message: "League history was not updated" };
    });
}

export function deleteLeagueHistory(league: string, season: string): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return remove(ref(db, `${league}/info/leagueHistory/${season}`))
    .then((): Result => {
      return { code: "success", message: "League history deleted" };
    })
    .catch((error): Result => {
      logEvent(analytics, 'The system failed to delete the league history', { error: error });
      return { code: "error", message: "League history was not deleted" };
    });
}

// league rules
export function getLeagueRules ( league: string ): Promise<Record<string, string> | null> {
  const dbRef = ref(getDatabase());
  return get(child(dbRef, league + `/info/leagueRules`)).then((snapshot): Record<string, string> | null => {
    if (snapshot.exists()) {
      return valueOf<Record<string, string>>(snapshot)
    } else {
      logEvent(analytics, 'No league rules available for ' + league);
      return null
    }
  }).catch((error) => {
    logEvent(analytics, 'Could not get league rules', { error: error });
    return null;
  });
}

export function addLeagueRule (league: string, rules: string): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return push(ref(db, league + '/info/leagueRules'), rules)
  .then((): Result => {
    return {code: "success", message: "Rule added"}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to update the league rules', {error: error} );
    return {code: "error", message: "League rule were not added"}
  });
}

export function updateLeagueRule (league: string, rule: string, text: string): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return set(ref(db, league + '/info/leagueRules/' + rule), text)
  .then((): Result => {
    return {code: "success", message: "Rule updated"}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to update a league rule', {error: error} );
    return {code: "error", message: "League rule was not updated"}
  });
}

export function deleteLeagueRule (league: string, rule: string): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase();
  return remove(ref(db, league + '/info/leagueRules/' + rule))
  .then((): Result => {
    return {code: "success", message: "Rule deleted"}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to delete the league rules', {error: error} );
    return {code: "error", message: "League rules were not deleted"}
  });
}
/****************** Feedback ******************/
export const submitFeedback = (kind: FeedbackKind, message: string, page: string) => callFunction('submitFeedback', { kind, message, page }, "Thanks! Your feedback was sent.")

/****************** Site admin ******************/
// Site-wide switches, kept at siteSettings/ (the set of settings is still to be decided; any key/value works)
export const getSiteSettings = (): Promise<SiteSettings> => (
  get(ref(getDatabase(), 'siteSettings')).then(snapshot => (snapshot.exists() ? valueOf<SiteSettings>(snapshot) : {}))
    .catch((error) => {
      logEvent(analytics, 'Could not get site settings', {error: error} );
      return {}
    })
)

// What anyone signed in may know about a league they aren't in (see the database rules); {} if it can't be read
export async function getPublicLeagueInfo (league: string): Promise<Partial<LeagueInfo>> {
  const fields = ['acceptingPlayers', 'icon', 'currentSeason'] as const
  try {
    const values = await Promise.all(fields.map(field => get(ref(getDatabase(), `${league}/info/${field}`))))
    return Object.fromEntries(fields.map((field, i) => [field, values[i].val() ?? undefined]))
  } catch (error) {
    logEvent(analytics, 'Could not read a league', {error: error} );
    return {}
  }
}

// Every league with its settings and member count, whether or not it takes new members
export async function getAllLeaguesForAdmin (): Promise<AdminLeague[]> {
  const db = getDatabase()
  const index = valueOf<LeagueNames | null>(await get(ref(db, 'leagueIndex'))) || {}
  return Promise.all(Object.keys(index).map(async (id): Promise<AdminLeague> => {
    const [info, players] = await Promise.all([get(ref(db, id + '/info')), get(ref(db, id + '/players'))])
    const members = Object.values(valueOf<Record<string, LeagueMember | null> | null>(players) || {}).filter(isMember)
    return { id, name: index[id], info: valueOf<LeagueInfo | null>(info) || {}, members }
  }))
}

// A site admin setting a league's plan by hand ("free", "plus" or "founding"; see services/plans). It goes through a
// Cloud Function because the plan can't be written from the browser.
export const setLeaguePlan = (league: string, plan: PlanId): Promise<Result> => (
  httpsCallable(functions, 'setLeaguePlan')({ league, plan })
    .then((): Result => ({code: "success", message: "Plan updated"}))
    .catch((error): Result => {
      logEvent(analytics, 'Could not change league plan', {error: error} );
      return {code: "error", message: "Plan not updated"}
    })
)

// Billing runs through Stripe in the Cloud Functions (functions/index.ts). Both return the Stripe page to send the
// browser to; { code: "error" } if it couldn't be opened.
export type StripePageResult = { code: "success"; url: string } | { code: "error"; message: string }

const stripePage = (name: string, data: Record<string, unknown>): Promise<StripePageResult> => httpsCallable<Record<string, unknown>, { url: string }>(functions, name)(data)
  .then((result): StripePageResult => ({code: "success", url: result.data.url}))
  .catch((error): StripePageResult => {
    logEvent(analytics, 'Could not open billing', {error: error} );
    return {code: "error", message: describeError(error).message || "Billing could not be opened"}
  })
export const startCheckout = (league: string, interval: "month" | "year") => stripePage('createCheckoutSession', { league, interval })
export const openBillingPortal = (league: string) => stripePage('createPortalSession', { league })

// The site's owner: always a site admin, and nobody (including themselves) can take it away
export const PERMANENT_SITE_ADMIN_UID = "sVg8LJeG6SOuNHbIGdS5g2UVGI82"


/****************** League membership and site admin (Cloud Functions) ******************/
// Who is in a league, what they may do and who runs the site can't be changed from the browser (the database rules
// refuse it). These ask the Cloud Functions in functions/, which check who is asking. Each gives back
// { code: "success" | "error", message, data }.
const callFunction = <T = unknown>(name: string, data?: Record<string, unknown>, successMessage = ""): Promise<FunctionResult<T>> => httpsCallable<Record<string, unknown>, T>(functions, name)(data || {})
  .then((result): FunctionResult<T> => ({code: "success", message: successMessage, data: result.data}))
  .catch((error): FunctionResult<T> => {
    logEvent(analytics, `Could not run ${name}`, {error: error} );
    return {code: "error", message: describeError(error).message || "Something went wrong. Try again."}
  })

export type MemberAction = "approve" | "promote" | "demote" | "makeTreasurer" | "removeTreasurer" | "readd" | "deny" | "kick" | "ban" | "unban" | "add" | "uninvite"

export const joinLeague = (league: string) => callFunction('joinLeague', { league }, "You asked to join the league!")
export const leaveLeague = (league: string) => callFunction('leaveLeague', { league }, "You left the league!")
// action: approve, promote, demote, readd, deny, kick, ban, unban, or add (someone not in the league yet; site admins only)
export const setMemberStatus = (league: string, memberId: string, action: MemberAction) => callFunction('setMemberStatus', { league, memberId, action })
// How a league admin invites someone: by the email they signed up with. They join once they accept (joinLeague).
export const addMemberByEmail = (league: string, email: string) => callFunction('setMemberStatus', { league, email, action: 'add' })
export const updateMember = (league: string, memberId: string, uDiscDisplayName: string, uDiscAliases: UDiscAliases) => (
  callFunction('updateMember', { league, memberId, uDiscDisplayName, uDiscAliases })
)
export const syncMyNames = () => callFunction('syncMyNames')
export const syncLeagueNames = (league: string) => callFunction<{ changed: number }>('syncLeagueNames', { league })
export const createLeague = (leagueName: string, doink: boolean) => callFunction<{ league: string }>('createLeague', { leagueName, doink: Boolean(doink) }, "New league created!")
export const deleteLeague = (league: string) => callFunction('deleteLeague', { league }, "You deleted the league!")
// League admins get the accounts of the people in their league; site admins get everyone with their admin status
export const listUsers = (league?: string) => callFunction<ListedUser[]>('listUsers', { league })

export const setSiteAdmin = (uid: string, siteAdmin: boolean): Promise<FunctionResult> => {
  if (!siteAdmin && uid === PERMANENT_SITE_ADMIN_UID) {
    return Promise.resolve({code: "error", message: "This site admin can't be removed"})
  }
  return callFunction('setSiteAdmin', { uid, siteAdmin }, siteAdmin ? "User is now a site admin" : "Site admin removed")
}
export const setLeagueSuspended = (league: string, suspended: boolean) => callFunction('setLeagueSuspended', { league, suspended }, suspended ? "League suspended" : "League unsuspended")
export const setSiteSetting = (key: string, value: boolean | string) => callFunction('setSiteSetting', { key, value }, "Setting saved")
// One-time setup for the database rules (the site owner only)
export const bootstrapAccess = () => callFunction<{ siteAdmins: number; leagues: number; namesCopied: number }>('bootstrapAccess')
// Also turns off their sign-in account
export const deleteUser = (uid: string) => callFunction('deleteUser', { uid }, "User removed")

// Saves the player's UDisc names on their own record, then has the functions copy them onto their entry in every
// league they're in (each league keeps its own copy, so pages never read another member's account).
// `aliases` ({ league, event }) are the other names UDisc exports for this player; left out, they aren't changed
export const updateUsersUDiscName = async (user: AppUser, name: string, aliases?: UDiscAliases): Promise<Result> => {
  const db = getDatabase()
  try {
    await update(ref(db, '/users/' + user.displayName + " " + user.uid), {
      uDiscDisplayName: name,
      ...(aliases && { uDiscAliases: aliases })
    })
  } catch (error) {
    logEvent(analytics, "Error updating your league membership", {error: error} );
    return {code: "error", message: "League Not Updated"}
  }
  // The name itself is saved; if the leagues can't be updated now, an admin can sync them from the players tab
  const synced = await syncMyNames()
  if (synced.code === "error") console.error("[updateUsersUDiscName] could not copy the name to the leagues", synced.message)
  return {code: "success", message: "League membership updated successfully!"}
}

// The league shown first whenever they come to the site; null clears it. Saved on their own record so it follows them
// to other devices.
export const setFavoriteLeague = async (user: AppUser, league: string | null): Promise<Result> => {
  try {
    await update(ref(getDatabase(), '/users/' + user.displayName + " " + user.uid), { favoriteLeague: league || null })
    return {code: "success", message: league ? "Favorite league saved" : "Favorite league cleared"}
  } catch (error) {
    logEvent(analytics, "Error saving favorite league", {error: error} );
    return {code: "error", message: "Could not save your favorite league"}
  }
}

export const getFeedback = (): Promise<FeedbackItem[]> => (
  get(ref(getDatabase(), 'feedback')).then(snapshot => (
    snapshot.exists() ? Object.entries(valueOf<Record<string, Omit<FeedbackItem, "id">>>(snapshot)).map(([id, item]) => ({ id, ...item })) : []
  ))
    .catch((error) => {
      logEvent(analytics, 'Could not get feedback', {error: error} );
      return []
    })
)
export const deleteFeedback = (id: string) => callFunction('deleteFeedback', { id })

// Re-exported so pages that read the signed-in person's record have the shape in one place
export type { UserRecord, BillingStatus }

// Takes doinks that were just saved on a card off each player's round count ({ doink player key: count }). Subtracting,
// rather than writing 0, keeps any doink added while the card was being submitted.
export function takeRoundDoinks (league: string, taken: Record<string, number>): Promise<Result> {
  if (!league) return missingLeague()
  const changes = Object.fromEntries(Object.entries(taken).map(([key, count]) => [`${key}/roundDoinks`, increment(-count)]))
  return update(ref(getDatabase(), league + '/doinkfund/players'), changes)
  .then((): Result => {
    return {code: "success", message: "Round doinks reset"}
  })
  .catch((error): Result => {
    logEvent(analytics, 'The system failed to reset the round doinks', {error: error} );
    return {code: "error", message: "Could not reset the round doinks"}
  });
}

/****************** Treasury ******************/
const saved = (work: Promise<unknown>, done: string, failure: string): Promise<Result> => work
  .then((): Result => ({code: "success", message: done}))
  .catch((error): Result => {
    logEvent(analytics, failure, {error: error} );
    return {code: "error", message: failure}
  })

export function addFee (league: string, fee: Fee): Promise<Result> {
  if (!league) return missingLeague()
  return saved(Promise.resolve(push(ref(getDatabase(), `${league}/treasury/fees`), fee)), "Charge added", "Could not add the charge")
}

export function deleteFee (league: string, feeId: string): Promise<Result> {
  if (!league) return missingLeague()
  return saved(remove(ref(getDatabase(), `${league}/treasury/fees/${feeId}`)), "Charge deleted", "Could not delete the charge")
}

// Assigns a fee to someone, or takes it off them
export function setFeeAssigned (league: string, feeId: string, uid: string, assigned: boolean): Promise<Result> {
  if (!league) return missingLeague()
  return saved(set(ref(getDatabase(), `${league}/treasury/fees/${feeId}/members/${uid}`), assigned ? {assigned: true} : null), "Charge updated", "Could not update the charge")
}

// `paidAt` null marks it unpaid again
export function setFeePaid (league: string, feeId: string, uid: string, paidAt: string | null): Promise<Result> {
  if (!league) return missingLeague()
  return saved(set(ref(getDatabase(), `${league}/treasury/fees/${feeId}/members/${uid}/paidAt`), paidAt), "Payment saved", "Could not save the payment")
}

// One charge for everyone's doinks. Written together, so it can't exist without coming off their doink balances.
// Flags people to be shown a payment reminder
export function sendReminders (league: string, uids: string[]): Promise<Result> {
  if (!league) return missingLeague()
  const sentAt = new Date().toISOString()
  return saved(update(ref(getDatabase(), `${league}/treasury/reminders`), Object.fromEntries(uids.map(uid => [uid, sentAt]))), uids.length === 1 ? "Reminder sent" : `${uids.length} reminders sent`, "Could not send the reminder")
}

export function dismissReminder (league: string, uid: string): Promise<Result> {
  if (!league) return missingLeague()
  return saved(remove(ref(getDatabase(), `${league}/treasury/reminders/${uid}`)), "Reminder dismissed", "Could not dismiss the reminder")
}

export function addDoinkCharge (league: string, amounts: Record<string, number>, fee: Fee): Promise<Result> {
  if (!league) return missingLeague()
  const db = getDatabase()
  const id = push(ref(db, `${league}/treasury/fees`)).key
  return saved(update(ref(db, league), {[`treasury/fees/${id}`]: fee, [`doinkfund/charged/${id}`]: amounts}), "Charge added", "Could not add the charge")
}

export function deleteDoinkPayment (league: string, paymentId: string): Promise<Result> {
  if (!league) return missingLeague()
  return saved(remove(ref(getDatabase(), `${league}/doinkfund/payments/${paymentId}`)), "Payment removed", "Could not remove the payment")
}

export function addCredit (league: string, credit: Credit): Promise<Result> {
  if (!league) return missingLeague()
  return saved(Promise.resolve(push(ref(getDatabase(), `${league}/treasury/credits`), credit)), "Added", "Could not add what's owed")
}

export function deleteCredit (league: string, creditId: string): Promise<Result> {
  if (!league) return missingLeague()
  return saved(remove(ref(getDatabase(), `${league}/treasury/credits/${creditId}`)), "Removed", "Could not remove it")
}

// `paidAt` null marks it as still owed
export function setCreditPaid (league: string, creditId: string, paidAt: string | null): Promise<Result> {
  if (!league) return missingLeague()
  return saved(set(ref(getDatabase(), `${league}/treasury/credits/${creditId}/paidAt`), paidAt), "Payout saved", "Could not save the payout")
}
