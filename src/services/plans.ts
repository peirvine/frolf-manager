import type { PlanId } from "../types"

export type { PlanId }

export interface Plan {
  id: PlanId
  label: string
}

// The billing levels a league can be on. A league with no plan saved is on the free plan.
export const PLANS: Plan[] = [
  { id: "free", label: "Free" },
  { id: "plus", label: "Plus" },
  { id: "founding", label: "Founding League" },
]

export const DEFAULT_PLAN: PlanId = "free"

// A league's plan id from its `info`; anything missing or unknown counts as free
export const planOf = (info: { plan?: string | null } | null | undefined): PlanId => PLANS.find(plan => plan.id === info?.plan)?.id ?? DEFAULT_PLAN

export const planLabel = (id: string): string => PLANS.find(plan => plan.id === id)?.label || id

// What each plan includes. Founding League is for the first leagues: everything Plus has, free forever. It isn't sold
// or shown to anyone; only a site admin can put a league on it.
//  - pastSeasons: seasons before the current one can be opened (Free keeps them, but locked)
//  - leagueHistory: the league's season-end summaries on the League History page
//  - doinkFund, handicaps, hats: those league features
//  - customRules: the league's own rules and blurb on the League History page
//  - treasury: dues, fees, doink collection, payouts, invoices and payment reminders
//  - rankingComparison: Elo and bag tag rankings side by side on the rankings page
export type Feature = "pastSeasons" | "leagueHistory" | "doinkFund" | "handicaps" | "hats" | "customRules" | "treasury" | "rankingComparison"

const PLUS_FEATURES: Feature[] = ["pastSeasons", "leagueHistory", "doinkFund", "handicaps", "hats", "customRules", "treasury", "rankingComparison"]
export const PLAN_FEATURES: Record<PlanId, Feature[]> = {
  free: [],
  plus: PLUS_FEATURES,
  founding: PLUS_FEATURES,
}

export const planHasFeature = (plan: PlanId, feature: Feature): boolean => (PLAN_FEATURES[plan] || []).includes(feature)

// Whether a league gets `feature`. With site billing off every league gets everything, as before billing existed.
export const leagueHasFeature = (info: { plan?: string | null } | null | undefined, feature: Feature, billingEnabled: boolean): boolean => !billingEnabled || planHasFeature(planOf(info), feature)

export interface PlanDetails {
  tagline: string
  price: string
  priceNote: string
  listed: boolean
}

// How the pricing page describes things. Founding League is never listed (a league only sees it once a site admin has
// given it to them). `price` is the headline
// price and `priceNote` the line under it (billing is per league, not per player).
export const PLAN_DETAILS: Record<PlanId, PlanDetails> = {
  free: { tagline: "Everything you need to run a league's current season", price: "$0", priceNote: "", listed: true },
  plus: { tagline: "Keep your league's history and add the extras", price: "$5/month", priceNote: "or $50/year, two months free. One price for the whole league.", listed: true },
  founding: { tagline: "Thank you for being one of the first leagues. You get everything in Plus, free forever.", price: "Free forever", priceNote: "", listed: false },
}

export const BASE_FEATURES: string[] = ["Elo rankings", "Add rounds from UDisc", "The current season's round history", "Start a new season whenever you like"]

export const FEATURE_LABELS: Record<Feature, string> = {
  pastSeasons: "Open past seasons' rounds",
  leagueHistory: "League history and season-end summaries",
  handicaps: "Handicaps on every round",
  doinkFund: "Doink fund",
  hats: "Hat tracking",
  customRules: "Your league's own rules and description",
  treasury: "League treasury tracking: dues, fees, payouts and reminders",
  rankingComparison: "Compare Elo and bag tag rankings side by side",
}
