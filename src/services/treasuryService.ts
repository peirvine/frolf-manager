import type { Credit, DoinkPayment, DoinkPlayer, Fee, FeeMember, LeagueMember } from '../types'

const cents = (value: number): number => Math.round(value * 100) / 100

export const amountFor = (fee: Fee, member: FeeMember): number => member.amount ?? fee.amount ?? 0

export interface DoinkBalance {
  key: string
  uid: string
  name: string
  // $1 a doink, up to the season cap
  owed: number
  paid: number
  // Put on charges, which are then marked paid or not like any other fee
  chargedPaid: number
  chargedUnpaid: number
  // Not yet paid or charged. Never below 0, even if more was collected than is now owed
  due: number
}

// <fee id>: { <doink player key>: amount }
export type DoinksCharged = Record<string, Record<string, number>>

export const doinkBalances = (
  players: Record<string, DoinkPlayer> | null | undefined,
  payments: Record<string, DoinkPayment> | null | undefined,
  maxDoink: number | string,
  fees?: Record<string, Fee> | null,
  // What each charge took from the fund. Resetting the fund clears it, and the charges stay.
  charged?: DoinksCharged | null
): DoinkBalance[] => {
  const cap = Number(maxDoink)
  return Object.entries(players || {}).filter(([, player]) => Boolean(player)).map(([key, player]) => {
    const doinks = Number(player.doinks) || 0
    const owed = Number.isFinite(cap) ? Math.min(doinks, cap) : doinks
    const paid = cents(Object.values(payments || {}).filter(payment => payment.player === key).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0))
    // A deleted charge, or one they were taken off, no longer counts, so the amount is due again
    let chargedPaid = 0
    let chargedUnpaid = 0
    for (const [feeId, amounts] of Object.entries(charged || {})) {
      const entry = fees?.[feeId]?.members?.[player.uid]
      const amount = Number(amounts?.[key]) || 0
      if (!entry) continue
      if (entry.paidAt) chargedPaid = cents(chargedPaid + amount)
      else chargedUnpaid = cents(chargedUnpaid + amount)
    }
    const due = cents(Math.max(0, owed - paid - chargedPaid - chargedUnpaid))
    return { key, uid: player.uid, name: player.name ?? "", owed, paid, chargedPaid, chargedUnpaid, due }
  })
}

// Charges a person hasn't paid. Doinks that haven't been put on a charge aren't included.
export const unpaidCharges = (fees: Record<string, Fee> | null | undefined, uid: string): Array<{ name: string; amount: number }> => (
  Object.values(fees || {}).flatMap(fee => {
    const entry = fee.members?.[uid]
    return entry && !entry.paidAt ? [{ name: fee.name, amount: amountFor(fee, entry) }] : []
  })
)

export interface Totals {
  collected: number
  outstanding: number
}

export const feeTotals = (fee: Fee): Totals => {
  const members = Object.values(fee.members || {})
  const total = (list: FeeMember[]) => cents(list.reduce((sum, member) => sum + amountFor(fee, member), 0))
  return { collected: total(members.filter(member => member.paidAt)), outstanding: total(members.filter(member => !member.paidAt)) }
}

// Everything collected and still owed, across all charges and the doink fund
export const treasuryTotals = (fees: Record<string, Fee> | null | undefined, balances: DoinkBalance[]): Totals => {
  const parts: Totals[] = [...Object.values(fees || {}).map(feeTotals), ...balances.map(balance => ({ collected: balance.paid, outstanding: balance.due }))]
  return {
    collected: cents(parts.reduce((sum, part) => sum + part.collected, 0)),
    outstanding: cents(parts.reduce((sum, part) => sum + part.outstanding, 0)),
  }
}

export interface PlayerCharge {
  id: string
  name: string
  season: string | number
  amount: number
  paidAt?: string
}

export type PlayerCredit = Omit<Credit, "player"> & { id: string }

export interface PlayerSummary {
  uid: string
  name: string
  charges: PlayerCharge[]
  credits: PlayerCredit[]
  // Missing for someone who isn't in the doink fund
  doinks?: { keys: string[]; owed: number; paid: number; chargedUnpaid: number; due: number }
  // What they still owe the league on charges. Doinks count once they've been put on one.
  owes: number
  // What the league still owes them
  owed: number
  // owed - owes: above 0 the league pays them, below 0 they pay the league
  net: number
}

const ACTIVE = ["Member", "Admin"]

// One row per active member, plus anyone who has left but still has something on record, in name order
export const playerSummaries = (
  members: LeagueMember[],
  fees: Record<string, Fee> | null | undefined,
  balances: DoinkBalance[],
  credits?: Record<string, Credit> | null
): PlayerSummary[] => {
  const byId = new Map(members.map(member => [member.id, member]))
  const oldestFirst = Object.entries(fees || {}).sort(([, a], [, b]) => a.createdAt.localeCompare(b.createdAt))
  const allCredits = Object.entries(credits || {}).sort(([, a], [, b]) => a.createdAt.localeCompare(b.createdAt))
  const uids = new Set([
    ...members.filter(member => ACTIVE.includes(member.membershipStatus ?? "")).map(member => member.id),
    ...oldestFirst.flatMap(([, fee]) => Object.keys(fee.members || {})),
    ...allCredits.map(([, credit]) => credit.player),
    ...balances.map(balance => balance.uid),
  ])

  return Array.from(uids).map((uid): PlayerSummary => {
    const charges = oldestFirst.filter(([, fee]) => fee.members?.[uid]).map(([id, fee]): PlayerCharge => (
      { id, name: fee.name, season: fee.season, amount: amountFor(fee, fee.members![uid]), paidAt: fee.members?.[uid].paidAt }
    ))
    const theirs = allCredits.filter(([, credit]) => credit.player === uid).map(([id, { player, ...credit }]): PlayerCredit => ({ id, ...credit }))
    // Someone who joined the fund twice has two balances
    const own = balances.filter(balance => balance.uid === uid)
    const sum = (values: number[]) => cents(values.reduce((total, value) => total + value, 0))
    const doinks = own.length
      ? { keys: own.map(b => b.key), owed: sum(own.map(b => b.owed)), paid: sum(own.map(b => b.paid)), chargedUnpaid: sum(own.map(b => b.chargedUnpaid)), due: sum(own.map(b => b.due)) }
      : undefined
    const owes = sum(charges.filter(charge => !charge.paidAt).map(charge => charge.amount))
    const owed = sum(theirs.filter(credit => !credit.paidAt).map(credit => credit.amount))
    const member = byId.get(uid)
    return {
      uid,
      name: member?.name || member?.uDiscDisplayName || own[0]?.name || "Former member",
      charges,
      credits: theirs,
      doinks,
      owes,
      owed,
      net: cents(owed - owes),
    }
  }).sort((a, b) => a.name.localeCompare(b.name))
}
