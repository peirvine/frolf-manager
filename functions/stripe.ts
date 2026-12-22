import { createRequire } from 'node:module'
import { defineSecret } from 'firebase-functions/params'
import type Stripe from 'stripe'
import { read } from './access.ts'

const require = createRequire(import.meta.url)

export const STRIPE_SECRET_KEY = defineSecret('STRIPE_SECRET_KEY')

// Stripe is loaded on first use, like firebase-admin, to keep the functions quick to load
export const stripeClient = (): Stripe => {
  const { default: StripeClient } = require('stripe') as typeof import('stripe')
  return new StripeClient(STRIPE_SECRET_KEY.value())
}

// Every subscription a league's Stripe customer has that could still charge them
export const liveSubscriptions = async (stripe: Stripe, customer: string): Promise<Stripe.Subscription[]> => (
  (await stripe.subscriptions.list({ customer, status: 'all', limit: 100 })).data
    .filter(subscription => subscription.status !== 'canceled' && subscription.status !== 'incomplete_expired')
)

// Stops charging a league, before its records (the only note of who was paying) are removed
export const cancelLeagueBilling = async (league: string): Promise<void> => {
  const customer = await read<string>(`${league}/billing/customerId`)
  if (!customer) return
  const stripe = stripeClient()
  for (const subscription of await liveSubscriptions(stripe, customer)) await stripe.subscriptions.cancel(subscription.id)
}
