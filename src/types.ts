// The shapes of what the app keeps in the Realtime Database and passes between its services and pages.
// Everything here mirrors how the data has always been saved, so optional fields are optional because Firebase
// drops empty lists and objects and older records predate some fields.

/****************** Results ******************/
export type ResultCode = "success" | "error"

// What every write and Cloud Function call reports back
export interface Result {
  code: ResultCode
  message: string
}

// A write that made a new record reports its key
export interface KeyedResult extends Result {
  key?: string
}

// A Cloud Function call: `data` is what the function returned
export interface FunctionResult<T = unknown> extends Result {
  data?: T
}

/****************** Users ******************/
// The signed-in person, as the app needs them (Firebase's User fits this)
export interface AppUser {
  uid: string
  displayName: string | null
  email?: string | null
  photoURL?: string | null
}

// The other names UDisc exports a player under
export interface UDiscAliases {
  league?: string
  event?: string
}

export type MembershipStatus =
  | "Member"
  | "Admin"
  | "Pending"
  | "Removed, you may reapply"
  | "Memership Denied"
  | "Banned from the League"
  | "Invited"

// A league on a person's own record (users/<name uid>/leagues)
export interface UserLeagueEntry {
  id: string
  isAdmin?: boolean
  isTreasurer?: boolean
  membershipStatus: MembershipStatus
}

// A person's record at users/<name uid>
export interface UserRecord {
  uid: string
  name?: string
  email?: string
  authProvider?: string
  uDiscDisplayName?: string
  uDiscAliases?: UDiscAliases
  favoriteLeague?: string | null
  siteAdmin?: boolean
  leagues?: UserLeagueEntry[]
}

// A member's entry in a league's players list
export interface LeagueMember {
  id: string
  name?: string
  isAdmin?: boolean
  isTreasurer?: boolean
  membershipStatus?: MembershipStatus
  uDiscDisplayName?: string
  // Saved by a league admin
  uDiscAliases?: UDiscAliases
  // Copied from the member's own record
  userAliases?: UDiscAliases
}

// What the listUsers function gives league and site admins
export interface ListedUser {
  key: string
  uid: string
  name?: string
  email?: string
  uDiscDisplayName: string
  siteAdmin?: boolean
}

/****************** Leagues ******************/
export type PlanId = "free" | "plus" | "founding"

export type BillingStatus = "trialing" | "active" | "past_due" | "unpaid" | "canceled" | "incomplete" | "incomplete_expired" | "paused"

// The public summary the billing webhook keeps on a league
export interface BillingSummary {
  status?: BillingStatus
  interval?: string | null
  renewsAt?: string | null
  trialEndsAt?: string | null
  cancelAtPeriodEnd?: boolean
  endsAt?: string | null
  pastDueSince?: string | null
  accessUntil?: string | null
}

// A league's settings at <league>/info
export interface LeagueInfo {
  leagueName?: string
  leagueAcronym?: string
  // Seasons made from the dashboard used to start on the bare number 1
  currentSeason?: string | number
  acceptingPlayers?: boolean
  isPreseason?: boolean
  // Leagues created before the key was fixed stored it as `isPreSeason`
  isPreSeason?: boolean
  doinkFund?: boolean
  handicaps?: boolean
  // How the rankings page orders players; leagues that never chose use Elo
  rankingSystem?: "elo" | "bagTag"
  blurb?: string
  icon?: string | null
  suspended?: boolean
  plan?: PlanId
  planSource?: "default" | "manual" | "stripe"
  billingSummary?: BillingSummary
  leagueHistory?: Record<string, LeagueHistoryEntry>
  leagueRules?: Record<string, string>
}

export type LeagueNames = Record<string, string>

/****************** Scorecards ******************/
// One row of a card: a player (or the Par row) with their hole scores. Every value is a string, as UDisc exports it.
// The Par row of a league export was saved with a numeric total
export interface CardPlayer {
  player: string
  total: string | number
  plusMinus: string
  rating?: string
  holes: string[]
}

// A player's handicap going into a round (see handicapService)
export interface HandicapEntry {
  handicap: number
  overParPerHole?: number
  rounds: number
  best: number
}

export interface CurrentHandicapEntry extends HandicapEntry {
  lastPlayed: number
}

export type HandicapList = Array<HandicapEntry & { player: string }>

// A card as it is saved under <league>/scorecards/<season>/<key>
export interface StoredCard {
  Course: string
  Layout: string
  Players: CardPlayer[]
  Date: string
  Par: string | number
  id?: number | string
  dateAdded?: string
  // The pasted export; league exports (uDiscLeagueAdd) saved the parsed rows instead
  rawUDiscCard?: string | Array<Record<string, string>>
  isOffSeason?: boolean
  handicapsApplied?: boolean
  handicaps?: HandicapList
  hatWinners?: string[]
  // { uDiscName: doinks thrown that round }, for the doink fund players on the card
  doinks?: Record<string, number>
}

export type ScorecardMap = Record<string, StoredCard>
export type ScorecardsBySeason = Record<string, ScorecardMap>

// A card the way the services pass it around before it is saved, and the shape calculateElo scores
export interface ParsedCard {
  course: string
  layout: string
  par: string | number
  date: string
  playerArray: CardPlayer[]
  rawUDiscCard?: string | Array<Record<string, string>>
  isOffSeason?: boolean
  handicapsApplied?: boolean
  handicaps?: HandicapList
  doinks?: Record<string, number>
}

/****************** Elo ******************/
// { uDiscName: rating }
export type EloMap = Record<string, number>
// { uDiscName: [newest, ..., 1000] }
export type EloHistories = Record<string, number[]>

// One scored card at <league>/eloTracking/<season>/<key>
export interface EloTrackingRecord {
  Course: string
  Layout: string
  Players: EloMap
  cardAverage: number
  strokesPerHole: number
  pointsPerThrow: number
  averageEloOfPlayers: number
  id?: number
  dateAdded?: string
}

// Everyone's rating after a round, at <league>/eloGraphData/<season>/<key>
export interface EloGraphEntry {
  course: string
  date: string
  holderElo: EloMap
}

// What calculateElo builds for the tracking record
export interface PrettyElo {
  course: string
  layout: string
  average: number
  strokesPerHole: number
  pointsPerThrow: number
  averageEloOfPlayers: number
  players: EloMap
}

export interface EloSwing {
  player: string
  from: number
  to: number
  change: number
}

export interface EloSpread {
  player: string
  spread: number
  rounds: number
}

// Saved with the season each time a card is scored
export interface EloStats {
  mostImproved?: EloSwing[]
  biggestDrop?: EloSwing[]
  mostConsistent?: EloSpread[]
  leastConsistent?: EloSpread[]
  calculatedAt?: number
}

/****************** Stats ******************/
export interface CourseCount {
  course: string
  count: number
}

export interface CourseDifficulty {
  course: string
  highestStrokesPerHole: number
}

export interface PlayerElo {
  player: string
  elo: number
}

export interface PlayerCount {
  player: string
  count: number
}

// One player's doinks in one round
export interface RoundDoinks extends PlayerCount {
  course: string
  date: string
}

export interface DoinkAverage {
  player: string
  average: number
  rounds: number
}

export interface Ace {
  player: string
  course: string
  hole: string
  date: string
  // Where the round is saved, when known (not stored with the ace itself)
  season?: string
  card?: string
}

export interface LeagueStats {
  season: string | number | undefined
  numberOfRounds: number
  mostPlayedCourse: CourseCount[]
  hardestCourse: CourseDifficulty[]
  mostAveragePlayer: PlayerElo[]
  currentElo: EloMap
  hats: boolean
  hatCounts: Record<string, number>
  mostHats: PlayerCount[]
  aces: Ace[]
  mostImproved: EloSwing[]
  biggestDrop: EloSwing[]
  mostConsistent: EloSpread[]
  leastConsistent: EloSpread[]
  doinkFund: boolean
  mostDoinks: PlayerCount[]
  fewestDoinks: PlayerCount[]
  mostDoinksInRound: RoundDoinks[]
  mostDoinksPerRound: DoinkAverage[]
  fewestDoinksPerRound: DoinkAverage[]
}

export interface SeasonEndStats extends LeagueStats {
  leastChanged: EloSwing[]
}

export interface PlayerStats {
  season: string | number | undefined
  numberOfRounds: number
  mostPlayedCourse: CourseCount[]
  hardestCourse: CourseDifficulty[]
}

/****************** League history ******************/
export interface Award {
  award?: string
  recipient?: string
}

// A season's summary at <league>/info/leagueHistory/<season>
export interface LeagueHistoryEntry {
  season: string
  stats: Partial<SeasonEndStats>
  awards?: Award[]
  tournamentRounds?: string[]
  seasonNotes?: string
  DNFList?: string[]
}

/****************** Doink fund ******************/
export interface DoinkPlayer {
  uid: string
  name?: string
  doinks: number | string
  // Doinks since this player's last submitted round; moved onto the card when the next one is added
  roundDoinks?: number
}

export interface DoinkExpense {
  expense: string
  amount: number | string
  date?: string
}

/****************** Future rounds ******************/
export interface FutureRoundCard {
  raw: string
  handicapsApplied: boolean
  submittedBy: string
  submittedByName: string
  course: string
  players: number
  submittedAt: number
}

export interface FutureRound {
  name: string
  status: "open" | "locked" | "scored"
  createdAt: number
  deadline?: number | null
  lockedAt?: number
  scoredAt?: number
  error?: string | null
  cards?: Record<string, FutureRoundCard>
}

/****************** Feedback ******************/
export type FeedbackKind = "bug" | "idea" | "other"

export interface FeedbackItem {
  id: string
  kind: FeedbackKind
  message: string
  page?: string
  uid?: string
  name?: string
  email?: string
  createdAt: number
}

/****************** Site admin ******************/
export type SiteSettings = Record<string, boolean | string>

export interface AdminLeague {
  id: string
  name: string
  info: LeagueInfo
  members: LeagueMember[]
}

/****************** Treasury ******************/
// Someone a fee has been assigned to
export interface FeeMember {
  assigned: true
  // What this person owes, on a charge where it differs from player to player (a doink collection)
  amount?: number
  // When it was marked paid; missing while it's still owed
  paidAt?: string
}

// League dues, or an extra charge such as a tournament entry, at <league>/treasury/fees/<id>
export interface Fee {
  name: string
  // Per player; missing when each member has their own amount
  amount?: number
  season: string | number
  createdAt: string
  members?: Record<string, FeeMember>
}

// Money recorded directly against a player's doinks, at <league>/doinkfund/payments/<id>
export interface DoinkPayment {
  // The doink fund player's key
  player: string
  amount: number
  paidAt: string
}

// Money the league owes a player (winnings, a reimbursement), at <league>/treasury/credits/<id>
export interface Credit {
  player: string
  name: string
  amount: number
  season: string | number
  createdAt: string
  // When it was paid out; missing while it's still owed
  paidAt?: string
}
