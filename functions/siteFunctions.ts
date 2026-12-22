import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { defineString } from 'firebase-functions/params'
import { PERMANENT_SITE_ADMIN_UID, db, read, requireSignIn, requireText, allUsers, requireSiteAdmin, requireLeague, rateLimit, authAdmin, type Data } from './access.ts'
import { audit } from './audit.ts'
import { memberList, rolesOf, treasurersOf, type Players } from './membership.ts'
import { bootstrap } from './bootstrap.ts'

// Where to announce new feedback: a Slack or Discord incoming-webhook URL, set in functions/.env as
// FEEDBACK_WEBHOOK_URL. Left empty, feedback is only saved.
const FEEDBACK_WEBHOOK_URL = defineString('FEEDBACK_WEBHOOK_URL', { default: '' })

interface FeedbackEntry {
  kind: string
  message: string
  page: string
  uid: string
  name: string
  email: string
  createdAt: number
}

// Never fails the submission: the feedback is already saved by the time this runs
const announce = async (entry: FeedbackEntry): Promise<void> => {
  const url = FEEDBACK_WEBHOOK_URL.value()
  if (!url) return
  const text = `New ${entry.kind} feedback from ${entry.name || 'someone'}${entry.email ? ` (${entry.email})` : ''}${entry.page ? ` on ${entry.page}` : ''}:\n${entry.message}`
  try {
    // "text" is Slack's field and "content" is Discord's; each ignores the other. Both are told not to let what someone
    // typed ping anyone: Slack by escaping its <...> syntax, Discord by allowing no mentions.
    const slack = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: slack, content: text.slice(0, 2000), allowed_mentions: { parse: [] } }) })
    if (!res.ok) console.error('Feedback notification failed:', res.status)
  } catch (error) {
    console.error('Feedback notification failed:', error instanceof Error ? error.message : error)
  }
}

// Feedback from signed-in users, read by site admins on the admin page. The browser can't write it directly, so it
// can be checked and capped here.
const FEEDBACK_KINDS = ['bug', 'idea', 'other']

export const submitFeedback = onCall<Data>(async ({ auth, data }) => {
  const uid = requireSignIn(auth)
  const kind = typeof data?.kind === 'string' && FEEDBACK_KINDS.includes(data.kind) ? data.kind : 'other'
  const message = requireText(data?.message, 'message', 2000)
  const page = typeof data?.page === 'string' ? data.page.slice(0, 200) : ''
  await rateLimit('feedback', uid, 5, 10 * 60 * 1000)
  const entry: FeedbackEntry = { kind, message, page, uid, name: auth?.token?.name || '', email: auth?.token?.email || '', createdAt: Date.now() }
  await db().ref('feedback').push(entry)
  await announce(entry)
  return { ok: true }
})

export const deleteFeedback = onCall<Data>(async ({ auth, data }) => {
  await requireSiteAdmin(auth)
  const id = requireText(data?.id, 'feedback', 100)
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new HttpsError('invalid-argument', 'Missing or invalid feedback.')
  await db().ref(`feedback/${id}`).remove()
  return { ok: true }
})

// Changes only a site admin can make

export const setSiteAdmin = onCall<Data>(async ({ auth, data }) => {
  await requireSiteAdmin(auth)
  const uid = requireText(data?.uid, 'user')
  const siteAdmin = data?.siteAdmin === true
  if (!siteAdmin && uid === PERMANENT_SITE_ADMIN_UID) throw new HttpsError('failed-precondition', "This site admin can't be removed.")
  const user = (await allUsers()).find(item => item.uid === uid)
  if (!user) throw new HttpsError('not-found', 'No such user.')
  await db().ref().update({ [`users/${user.key}/siteAdmin`]: siteAdmin, [`siteAdmins/${uid}`]: siteAdmin ? true : null })
  await audit({ league: '', action: siteAdmin ? 'siteAdmin:add' : 'siteAdmin:remove', actor: auth?.uid ?? null, member: uid })
  return { ok: true }
})

export const setLeagueSuspended = onCall<Data>(async ({ auth, data }) => {
  await requireSiteAdmin(auth)
  const league = await requireLeague(data?.league)
  await db().ref(`${league}/info`).update({ suspended: data?.suspended === true })
  return { ok: true }
})

export const setSiteSetting = onCall<Data>(async ({ auth, data }) => {
  await requireSiteAdmin(auth)
  const key = requireText(data?.key, 'setting', 60)
  if (!/^[A-Za-z0-9_]+$/.test(key)) throw new HttpsError('invalid-argument', 'Setting names are letters, numbers and underscores.')
  const value = data?.value
  if (typeof value !== 'boolean' && !(typeof value === 'string' && value.length <= 500)) throw new HttpsError('invalid-argument', 'A setting is on/off or short text.')
  await db().ref(`siteSettings/${key}`).set(value)
  return { ok: true }
})

// Removes the user's record and their place in every league, and turns off their sign-in account so they can't come
// back (it can be turned on again in the Firebase console).
export const deleteUser = onCall<Data>(async ({ auth, data }) => {
  await requireSiteAdmin(auth)
  const uid = requireText(data?.uid, 'user')
  if (uid === PERMANENT_SITE_ADMIN_UID) throw new HttpsError('failed-precondition', "This site admin can't be removed.")
  const user = (await allUsers()).find(item => item.uid === uid)
  if (!user) throw new HttpsError('not-found', 'No such user.')
  const writes: Record<string, unknown> = { [`users/${user.key}`]: null, [`siteAdmins/${uid}`]: null }
  const index = (await read<Record<string, string>>('leagueIndex')) || {}
  await Promise.all(Object.keys(index).map(async (id) => {
    const players = (await read<Players>(`${id}/players`)) || {}
    const remaining = memberList(players).filter(member => member.id !== uid)
    if (remaining.length !== memberList(players).length) {
      writes[`${id}/players`] = remaining.length ? remaining : null
      writes[`${id}/memberRoles`] = rolesOf(remaining)
      writes[`${id}/treasurers`] = treasurersOf(remaining)
    }
  }))
  await db().ref().update(writes)
  await audit({ league: '', action: 'user:delete', actor: auth?.uid ?? null, member: uid })
  return { ok: true, signInDisabled: await disableSignIn(uid) }
})

// false if the sign-in account couldn't be turned off (the records are gone either way)
const disableSignIn = async (uid: string): Promise<boolean> => {
  try {
    await authAdmin().updateUser(uid, { disabled: true })
    await authAdmin().revokeRefreshTokens(uid)
    return true
  } catch (error) {
    console.error('Could not turn off sign-in for', uid, error instanceof Error ? error.message : error)
    return false
  }
}

export const bootstrapAccess = onCall<Data>(async ({ auth }) => {
  const uid = requireSignIn(auth)
  if (uid !== PERMANENT_SITE_ADMIN_UID) throw new HttpsError('permission-denied', 'Only the site owner can do that.')
  return bootstrap()
})
