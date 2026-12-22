import './options.ts'
import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { defineSecret, defineString } from 'firebase-functions/params'
import type Stripe from 'stripe'
import { TRIAL_DAYS, fromSubscription, planToSave, expired, canChangePlan, concerns, type BillingSummary, type PlanId, type Prices } from './billing.ts'
import { db, read, requireLeagueAdmin, requireSiteAdmin, requireLeague, type Data } from './access.ts'
import { STRIPE_SECRET_KEY, stripeClient, liveSubscriptions } from './stripe.ts'

// League, membership and site-admin functions live in their own files
export * from './leagueFunctions.ts'
export * from './siteFunctions.ts'
export { auditTreasury, auditDoinkFund, auditDoinkLimit, auditScorecards } from './audit.ts'

// Stripe billing for leagues: one subscription per league. The browser never changes a league's plan; the webhook
// below does, from what Stripe reports. Set these before deploying (test-mode keys first):
//   firebase functions:secrets:set STRIPE_SECRET_KEY
//   firebase functions:secrets:set STRIPE_WEBHOOK_SECRET
// and PRICE_PLUS_MONTHLY / PRICE_PLUS_YEARLY (the Stripe price ids) and SITE_URL in functions/.env.
const STRIPE_WEBHOOK_SECRET = defineSecret('STRIPE_WEBHOOK_SECRET')
const PRICE_PLUS_MONTHLY = defineString('PRICE_PLUS_MONTHLY')
const PRICE_PLUS_YEARLY = defineString('PRICE_PLUS_YEARLY')
const SITE_URL = defineString('SITE_URL')

// What's kept about a league's billing: its info (public) and its Stripe ids (private)
interface LeagueInfo {
  plan?: PlanId
  planSource?: string
  billingSummary?: BillingSummary
}
interface LeagueBilling {
  customerId?: string
  subscriptionId?: string
  hadTrial?: boolean
}

// Just the site's address, whatever was typed into SITE_URL (a path or trailing slash would double up in the return links)
const siteUrl = (): string => new URL(SITE_URL.value()).origin
const prices = (): Prices => ({ plusMonthly: PRICE_PLUS_MONTHLY.value(), plusYearly: PRICE_PLUS_YEARLY.value() })

// What an error says about itself, if anything
const describe = (error: unknown): { type?: unknown; code?: unknown; message?: string } => {
  if (!error || typeof error !== 'object') return {}
  const { type, code, message } = error as { type?: unknown; code?: unknown; message?: unknown }
  return { type, code, message: typeof message === 'string' ? message : undefined }
}

// Runs a Stripe call and, if Stripe refuses, reports Stripe's own reason to the page (and the log) instead of a bare
// "internal error", e.g. "No such price" when test and live keys are mixed
const stripeCall = async <T>(action: string, work: () => Promise<T>): Promise<T> => {
  try {
    return await work()
  } catch (error) {
    const { type, code, message } = describe(error)
    console.error(`Stripe ${action} failed:`, type, code, message)
    throw new HttpsError('failed-precondition', `Stripe: ${message || 'the request failed'}`)
  }
}

// One Stripe customer per league, remembered so later purchases use the same one
const customerFor = async (stripe: Stripe, league: string, email: string | undefined): Promise<string> => {
  const saved = await read<string>(`${league}/billing/customerId`)
  if (saved) return saved
  const name = await read<string>(`leagueIndex/${league}`)
  const customer = await stripeCall('customer', () => stripe.customers.create({ name: name || league, email: email || undefined, metadata: { league } }))
  await db().ref(`${league}/billing`).update({ customerId: customer.id })
  return customer.id
}

export const createCheckoutSession = onCall<Data>({ secrets: [STRIPE_SECRET_KEY] }, async ({ auth, data }) => {
  const interval = data?.interval
  const league = await requireLeagueAdmin(auth, data?.league)
  if (interval !== 'month' && interval !== 'year') throw new HttpsError('invalid-argument', 'Pick monthly or yearly.')

  if ((await read(`${league}/info/plan`)) === 'founding') throw new HttpsError('failed-precondition', 'This league is a Founding League, which is free forever. There is nothing to buy.')
  const stripe = stripeClient()
  const billing = (await read<LeagueBilling>(`${league}/billing`)) || {}
  const customer = await customerFor(stripe, league, auth?.token.email)
  if ((await stripeCall('subscriptions', () => liveSubscriptions(stripe, customer))).some(({ status }) => status !== 'incomplete')) {
    throw new HttpsError('failed-precondition', 'This league already has a subscription. Use Manage billing to change it.')
  }
  // A league only gets the trial once
  const trial = billing.hadTrial ? {} : { trial_period_days: TRIAL_DAYS }

  const session = await stripeCall('checkout', () => stripe.checkout.sessions.create({
    mode: 'subscription',
    customer,
    client_reference_id: league,
    line_items: [{ price: interval === 'year' ? PRICE_PLUS_YEARLY.value() : PRICE_PLUS_MONTHLY.value(), quantity: 1 }],
    subscription_data: { ...trial, metadata: { league } },
    payment_method_collection: 'always',
    success_url: `${siteUrl()}/dashboard?billing=success&league=${encodeURIComponent(league)}`,
    cancel_url: `${siteUrl()}/dashboard?billing=cancelled`,
  }))
  return { url: session.url }
})

export const createPortalSession = onCall<Data>({ secrets: [STRIPE_SECRET_KEY] }, async ({ auth, data }) => {
  const league = await requireLeagueAdmin(auth, data?.league, { allowSuspended: true })
  const customer = await read<string>(`${league}/billing/customerId`)
  if (!customer) throw new HttpsError('failed-precondition', 'This league has no billing yet.')
  const session = await stripeCall('portal', () => stripeClient().billingPortal.sessions.create({ customer, return_url: `${siteUrl()}/dashboard` }))
  return { url: session.url }
})

// A site admin setting a league's plan by hand (comped or founding leagues). Webhooks leave these alone until the
// league subscribes itself.
export const setLeaguePlan = onCall<Data>(async ({ auth, data }) => {
  const plan = data?.plan
  await requireSiteAdmin(auth)
  if (plan !== 'free' && plan !== 'plus' && plan !== 'founding') throw new HttpsError('invalid-argument', 'Unknown plan.')
  const league = await requireLeague(data?.league)
  await db().ref(`${league}/info`).update({ plan, planSource: 'manual' })
  return { ok: true }
})

// Stripe gives a customer as its id, or as the whole record when it was asked to expand it
const idOf = (customer: string | { id: string }): string => (typeof customer === 'string' ? customer : customer.id)

// Saves what Stripe says about a subscription onto the league. Safe to run more than once for the same event.
const applySubscription = async (subscription: Stripe.Subscription, league: string, purchase = false): Promise<void> => {
  // A deleted league gets nothing written back
  if (!(await read(`leagueIndex/${league}`))) return
  const info = (await read<LeagueInfo>(`${league}/info`)) || {}
  const billing = (await read<LeagueBilling>(`${league}/billing`)) || {}
  if (!concerns(billing, { id: subscription.id, customer: idOf(subscription.customer), status: subscription.status }, purchase)) return
  const result = fromSubscription(subscription, prices(), info.billingSummary || {})

  await db().ref(`${league}/billing`).update({
    customerId: idOf(subscription.customer),
    subscriptionId: subscription.id,
    ...(subscription.trial_end ? { hadTrial: true } : {}),
  })
  const update: LeagueInfo = { billingSummary: result.summary }
  if (canChangePlan(info, billing, purchase) && result.plan) {
    update.planSource = 'stripe'
    // Good standing, or a grace week after cancelling or a failed payment, is on the plan; the daily check (and any
    // later event) drops it to Free once the week is over
    const plan = planToSave(subscription.status, result)
    if (plan) update.plan = plan
  }
  await db().ref(`${league}/info`).update(update)
}

const leagueOf = async (stripe: Stripe, subscription: Stripe.Subscription): Promise<string | null> => {
  if (subscription.metadata?.league) return subscription.metadata.league
  const customer = await stripe.customers.retrieve(idOf(subscription.customer))
  return customer.deleted ? null : customer.metadata?.league || null
}

export const stripeWebhook = onRequest({ secrets: [STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET] }, async (req, res) => {
  const stripe = stripeClient()
  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(req.rawBody, req.headers['stripe-signature'] ?? '', STRIPE_WEBHOOK_SECRET.value())
  } catch (error) {
    console.error('Bad webhook signature', describe(error).message)
    res.status(400).send('Bad signature')
    return
  }

  try {
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object
      if (session.mode === 'subscription' && session.subscription) {
        const subscription = await stripe.subscriptions.retrieve(idOf(session.subscription))
        const league = session.client_reference_id || await leagueOf(stripe, subscription)
        if (league) await applySubscription(subscription, league, true)
      }
    } else if (event.type.startsWith('customer.subscription.')) {
      // Every customer.subscription.* event carries the subscription. It's read again, since events can arrive out of
      // order and the one in hand may be out of date.
      const subscription = await stripe.subscriptions.retrieve((event.data.object as Stripe.Subscription).id)
      const league = await leagueOf(stripe, subscription)
      if (league) await applySubscription(subscription, league)
    }
  } catch (error) {
    // A 500 makes Stripe send the event again
    console.error('Webhook failed', event.type, error)
    res.status(500).send('Failed')
    return
  }
  res.json({ received: true })
})

// Every day: leagues whose cancelled or unpaid subscription has run past its grace week go back to Free. Their data
// stays; the plan just stops including the extras.
export const dropExpiredPlans = onSchedule('every day 06:00', async () => {
  const index = (await read<Record<string, string>>('leagueIndex')) || {}
  await Promise.all(Object.keys(index).map(async (league) => {
    const info = await read<LeagueInfo>(`${league}/info`)
    if (info?.planSource !== 'stripe' || !expired(info.billingSummary)) return
    await db().ref(`${league}/info`).update({ plan: 'free', 'billingSummary/accessUntil': null })
  }))
})
