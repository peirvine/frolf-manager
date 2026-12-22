// A record of who changed money, rounds and roles, kept at auditLog/ where only site admins can read it and no browser
// can write it. Changes the Cloud Functions make are logged by the function, which knows who asked.
import { onValueWritten } from 'firebase-functions/v2/database'
import { db } from './access.ts'

export const audit = async (entry: { league: string; action: string; actor: string | null; [detail: string]: unknown }): Promise<void> => {
  await db().ref('auditLog').push({ at: Date.now(), ...entry })
}

// A round's pasted export is long and already on the card
const trim = (value: unknown): unknown => {
  if (!value || typeof value !== 'object') return value ?? null
  const { rawUDiscCard, ...rest } = value as Record<string, unknown>
  return rawUDiscCard === undefined ? value : rest
}

// Logs what people change from their browsers under `ref`; the functions' own writes are left to them
const watch = (ref: string) => onValueWritten(ref, async (event) => {
  if (event.authType === 'admin') return
  const { league } = event.params as Record<string, string>
  await db().ref('auditLog').push({
    at: Date.now(), league, action: 'write', path: event.ref, actor: event.authId || null,
    before: trim(event.data.before.val()), after: trim(event.data.after.val()),
  })
})

export const auditTreasury = watch('/{league}/treasury/{kind}/{id}')
export const auditDoinkFund = watch('/{league}/doinkfund/{kind}/{id}')
export const auditDoinkLimit = watch('/{league}/doinkfund/maxDoink')
export const auditScorecards = watch('/{league}/scorecards/{season}/{card}')
