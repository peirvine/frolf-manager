// The billing rules, kept free of Stripe and Firebase so they can be tested on their own.
//
// A league keeps Plus while its subscription is active or in a trial. If it's cancelled or its payments fail, it
// keeps Plus for a week more (GRACE_DAYS) and is then dropped to Free by the daily check. Cancelling at the end of
// a billing cycle means Stripe reports the subscription as ended when the paid period runs out, so the week starts
// then.

export const GRACE_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000
export const TRIAL_DAYS = 30

export type PlanId = "free" | "plus" | "founding"

// The Stripe price ids we sell
export interface Prices {
  plusMonthly: string
  plusYearly: string
}

// The parts of a Stripe subscription the rules read (times are seconds since 1970)
export interface SubscriptionLike {
  status: string
  current_period_end?: number | null
  trial_end?: number | null
  ended_at?: number | null
  canceled_at?: number | null
  cancel_at?: number | null
  cancel_at_period_end?: boolean | null
  items?: { data?: Array<{ price?: { id?: string; recurring?: { interval?: string } | null } | null }> }
}

// The public summary kept on the league's info (dates are ISO strings)
export interface BillingSummary {
  status?: string
  interval?: string | null
  renewsAt?: string | null
  trialEndsAt?: string | null
  cancelAtPeriodEnd?: boolean
  endsAt?: string | null
  pastDueSince?: string | null
  accessUntil?: string | null
}

export interface SubscriptionResult {
  plan: PlanId | null
  accessUntil: string | null
  summary: BillingSummary
}

// Stripe price id -> our plan id. Both Plus prices (monthly and yearly) map to "plus".
export const planForPrice = (priceId: string | null | undefined, prices: Prices): PlanId | null => {
  if (!priceId) return null
  if (priceId === prices.plusMonthly || priceId === prices.plusYearly) return "plus"
  return null
}

const iso = (ms: number): string => new Date(ms).toISOString()
const fromUnix = (seconds: number | null | undefined): number | null => (seconds ? seconds * 1000 : null)

// What to save for a league from its Stripe subscription.
//  - plan: the plan the league should be on now (null when the price isn't one we sell)
//  - summary: the public summary kept on the league's info (status, renewal and cut-off dates)
//  - accessUntil: when the league drops to Free if nothing changes, or null while it's in good standing
// `previous` is the summary saved last time, so a payment problem's grace week starts when the problem started.
export const fromSubscription = (subscription: SubscriptionLike, prices: Prices, previous: BillingSummary = {}, now = Date.now()): SubscriptionResult => {
  const priceId = subscription.items?.data?.[0]?.price?.id
  const plan = planForPrice(priceId, prices)
  const status = subscription.status
  const renewsAt = fromUnix(subscription.current_period_end)
  const trialEndsAt = fromUnix(subscription.trial_end)

  let accessUntil: number | null = null
  if (status === "past_due" || status === "unpaid") {
    const since = previous.pastDueSince ? Date.parse(previous.pastDueSince) : now
    accessUntil = since + GRACE_DAYS * DAY_MS
  } else if (status === "canceled" || status === "incomplete_expired") {
    const ended = fromUnix(subscription.ended_at) || fromUnix(subscription.canceled_at) || now
    accessUntil = ended + GRACE_DAYS * DAY_MS
  }

  // Stripe records a cancellation either as "at the end of the period" or as a set date (cancel_at), depending on
  // where it was done; both mean the subscription is ending on `endsAt`
  const endsAt = subscription.cancel_at_period_end || subscription.cancel_at ? (fromUnix(subscription.cancel_at) || renewsAt) : null

  return {
    plan,
    accessUntil: accessUntil === null ? null : iso(accessUntil),
    summary: {
      status,
      interval: subscription.items?.data?.[0]?.price?.recurring?.interval || null,
      renewsAt: renewsAt === null ? null : iso(renewsAt),
      trialEndsAt: trialEndsAt === null ? null : iso(trialEndsAt),
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end || subscription.cancel_at),
      endsAt: endsAt ? iso(endsAt) : null,
      pastDueSince: status === "past_due" || status === "unpaid" ? iso(previous.pastDueSince ? Date.parse(previous.pastDueSince) : now) : null,
      accessUntil: accessUntil === null ? null : iso(accessUntil),
    },
  }
}

// Whether a subscription in this state should have the league on its plan right now. A cancelled or unpaid one
// keeps its plan until accessUntil passes (see expired), so only a fully good state sets it straight away.
export const isInGoodStanding = (status: string | undefined): boolean => status === "active" || status === "trialing"

// The plan a webhook should save for a subscription, or null to leave the plan as it is. Good standing, and a
// cancelled or unpaid subscription still inside its grace week, are on the plan the subscription is for; once the
// grace week has passed the league is on Free. Saving it each time keeps the plan matching what the billing tab says.
export const planToSave = (status: string, result: Pick<SubscriptionResult, "plan" | "accessUntil">, now = Date.now()): PlanId | null => {
  if (!result.plan) return null
  if (isInGoodStanding(status)) return result.plan
  if (result.accessUntil) return Date.parse(result.accessUntil) > now ? result.plan : 'free'
  return null
}

// A league past its cut-off date with no good-standing subscription drops to Free
export const expired = (summary: BillingSummary | null | undefined, now = Date.now()): boolean => Boolean(
  summary?.accessUntil && !isInGoodStanding(summary.status) && Date.parse(summary.accessUntil) <= now
)

// Whether news about a subscription is about what this league is paying for now: not another customer's, and not an
// old subscription ending after a new one replaced it
export const concerns = (billing: { customerId?: string; subscriptionId?: string }, subscription: { id: string; customer: string; status: string }, purchase = false): boolean => {
  if (billing.customerId && billing.customerId !== subscription.customer) return false
  if (billing.subscriptionId && billing.subscriptionId !== subscription.id) return purchase || isInGoodStanding(subscription.status)
  return true
}

// Whether a webhook may change this league's plan. A plan a site admin set by hand (a comped or founding league) is
// left alone unless the league has bought a subscription itself: it already has one on record, or this event is the
// purchase (the completed checkout).
// A Founding League is free forever: nothing from Stripe ever changes its plan.
export const canChangePlan = (info: { plan?: string; planSource?: string } | null | undefined, billing: { subscriptionId?: string } | null | undefined, purchase = false): boolean => (
  info?.plan !== "founding" && (info?.planSource !== "manual" || Boolean(billing?.subscriptionId) || purchase)
)
