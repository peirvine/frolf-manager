// Tests for ../database.rules.json against the database emulator. Run from the project folder with:
//   npm run test:rules
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { initializeTestEnvironment, assertSucceeds, assertFails, type RulesTestEnvironment } from '@firebase/rules-unit-testing'

const OWNER = 'owner1'
const ALICE = 'alice1' // admin of lg
const BOB = 'bob1' // member of lg
const CAROL = 'carol1' // signed in, in no league
const ADMIN2 = 'admin2' // admin of other

let env: RulesTestEnvironment
const as = (uid: string) => env.authenticatedContext(uid, { email: `${uid}@example.com` }).database()
const anon = () => env.unauthenticatedContext().database()

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-dgm-rules',
    database: { host: '127.0.0.1', port: 9100, rules: fs.readFileSync(path.join(import.meta.dirname, '..', 'database.rules.json'), 'utf8') },
  })
})
test.after(async () => { await env.cleanup() })

test.beforeEach(async () => {
  await env.clearDatabase()
  await env.withSecurityRulesDisabled(async (context) => {
    await context.database().ref().set({
      siteSettings: { billingEnabled: false },
      siteAdmins: { [OWNER]: true },
      leagueIndex: { lg: 'League G', other: 'Other League' },
      users: {
        [`Owner ${OWNER}`]: { uid: OWNER, name: 'Owner', email: `${OWNER}@example.com`, siteAdmin: true },
        [`Alice ${ALICE}`]: { uid: ALICE, name: 'Alice', email: `${ALICE}@example.com`, siteAdmin: false, leagues: [{ id: 'lg', membershipStatus: 'Admin' }] },
        [`Bob ${BOB}`]: { uid: BOB, name: 'Bob', email: `${BOB}@example.com`, leagues: [{ id: 'lg', membershipStatus: 'Member' }] },
        [`Carol ${CAROL}`]: { uid: CAROL, name: 'Carol', email: `${CAROL}@example.com` },
      },
      lg: {
        info: { leagueName: 'League G', acceptingPlayers: true, currentSeason: 'Season 1', plan: 'free' },
        players: [{ id: ALICE, name: 'Alice', membershipStatus: 'Admin' }, { id: BOB, name: 'Bob', membershipStatus: 'Member' }],
        memberRoles: { [ALICE]: 'Admin', [BOB]: 'Member' },
        scorecards: { 'Season 1': { card1: { Course: 'Bryant' } } },
        doinkfund: { players: [{ uid: BOB, doinks: 0 }], expenses: [], maxDoink: 50 },
        billing: { customerId: 'cus_1' },
      },
      other: {
        info: { leagueName: 'Other League', acceptingPlayers: true },
        players: [{ id: ADMIN2, name: 'Admin2', membershipStatus: 'Admin' }],
        memberRoles: { [ADMIN2]: 'Admin' },
        scorecards: { 'Season 1': { card9: { Course: 'Elsewhere' } } },
      },
    })
  })
})

test('signed out: only the site settings can be read', async () => {
  await assertSucceeds(anon().ref('siteSettings/billingEnabled').get())
  await assertFails(anon().ref('leagueIndex').get())
  await assertFails(anon().ref('lg/info').get())
  await assertFails(anon().ref('users').get())
  await assertFails(anon().ref('siteSettings/billingEnabled').set(true))
})

test('signed in but in no league: can find leagues, not read or change one', async () => {
  const db = as(CAROL)
  await assertSucceeds(db.ref('leagueIndex').get())
  await assertSucceeds(db.ref('lg/info/acceptingPlayers').get())
  await assertSucceeds(db.ref('lg/info/currentSeason').get())
  await assertFails(db.ref('lg/info').get())
  await assertFails(db.ref('lg/info/billingSummary').get())
  await assertFails(db.ref('lg').get())
  await assertFails(db.ref('lg/players').get())
  await assertFails(db.ref('lg/scorecards').get())
  await assertFails(db.ref('lg/scorecards/Season 1/new1').set({ Course: 'x' }))
  await assertFails(db.ref('lg/info/blurb').set('hi'))
  await assertFails(db.ref('lg/currentElo/Season 1').set({ Carol: 1000 }))
  await assertFails(db.ref('lg/memberRoles/' + CAROL).set('Admin'))
  await assertFails(db.ref('lg/players').set([{ id: CAROL, membershipStatus: 'Admin' }]))
  await assertFails(db.ref('leagueIndex/lg').remove())
  await assertFails(db.ref('lg').remove())
})

test('nobody can write the site settings, the site admin list or billing from the browser', async () => {
  for (const uid of [CAROL, BOB, ALICE, OWNER]) {
    const db = as(uid)
    await assertFails(db.ref('siteSettings/billingEnabled').set(true))
    await assertFails(db.ref('siteAdmins/' + uid).set(true))
    await assertFails(db.ref('lg/billing/customerId').set('cus_x'))
    await assertFails(db.ref('lg/memberRoles/' + uid).set('Admin'))
    await assertFails(db.ref('lg/players').set([{ id: uid, membershipStatus: 'Admin' }]))
  }
})

test('a person reads and edits only the safe parts of their own record', async () => {
  const db = as(CAROL)
  await assertSucceeds(db.ref(`users/Carol ${CAROL}`).get())
  await assertSucceeds(db.ref(`users/Carol ${CAROL}/uDiscDisplayName`).set('Carol D'))
  await assertSucceeds(db.ref(`users/Carol ${CAROL}`).update({ uDiscDisplayName: 'C', uDiscAliases: { league: 'cd' } }))
  await assertSucceeds(db.ref(`users/Carol ${CAROL}/favoriteLeague`).set('lg'))
  await assertFails(db.ref(`users/Carol ${CAROL}/siteAdmin`).set(true))
  await assertFails(db.ref(`users/Carol ${CAROL}`).update({ siteAdmin: true }))
  await assertFails(db.ref(`users/Carol ${CAROL}/leagues`).set([{ id: 'lg', membershipStatus: 'Admin' }]))
  await assertFails(db.ref(`users/Carol ${CAROL}/uid`).set('someoneElse'))
  await assertFails(db.ref(`users/Carol ${CAROL}/email`).set('x@y.com'))
  await assertFails(db.ref(`users/Bob ${BOB}`).get())
  await assertFails(db.ref(`users/Bob ${BOB}/uDiscDisplayName`).set('hacked'))
  await assertFails(db.ref('users').get())
})

test('signing up writes a record the person owns, with no admin or league fields', async () => {
  const db = as('newbie1')
  const key = 'users/New Person newbie1'
  const record = { uid: 'newbie1', name: 'New Person', authProvider: 'google', email: 'newbie1@example.com', uDiscDisplayName: '' }
  await assertFails(db.ref(key).update({ ...record, email: 'someone.else@example.com' }))
  await assertFails(db.ref(key).update({ ...record, uid: 'other' }))
  await assertFails(db.ref(key).update({ ...record, siteAdmin: false }))
  for (const [field, value] of Object.entries(record)) {
    await assertSucceeds(db.ref(`${key}/${field}`).set(value).catch(error => { throw new Error(`${field}: ${error.message}`) }))
  }
  await assertSucceeds(db.ref(key).update(record))
  await assertFails(as('other1').ref('users/New Person newbie1/name').set('x'))
})

test('a member reads the league and adds rounds, but cannot change or remove one', async () => {
  const db = as(BOB)
  await assertSucceeds(db.ref('lg/players').get())
  await assertSucceeds(db.ref('lg/scorecards').get())
  await assertSucceeds(db.ref('lg/scorecards/Season 1/new1').set({ Course: 'Bryant', Players: [] }))
  await assertSucceeds(db.ref('lg/scorecards/Season 1/new1/hatWinners').set(['Bob']))
  // A new round and the aces on it are saved together
  await assertSucceeds(db.ref().update({
    'lg/scorecards/Season 1/new2': { Course: 'Bryant', Players: [] },
    'lg/aces/Season 1/new2': [{ player: 'Bob', course: 'Bryant', hole: '3', date: '2026-06-01 1800' }],
  }))
  await assertSucceeds(db.ref('lg/aces').get())
  await assertFails(as(CAROL).ref('lg/aces/Season 1/new3').set([]))
  await assertFails(db.ref('lg/scorecards/Season 1/card1').set({ Course: 'Edited' }))
  await assertFails(db.ref('lg/scorecards/Season 1/card1').remove())
  await assertFails(db.ref('lg/scorecards/Season 1').remove())
  await assertSucceeds(db.ref('lg/currentElo/Season 1').update({ Bob: 1010 }))
  await assertSucceeds(db.ref('lg/eloDelta/Season 1').update({ Bob: 10 }))
  await assertSucceeds(db.ref('lg/eloTracking/Season 1/x').set({ a: 1 }))
  await assertSucceeds(db.ref('lg/eloGraphData/Season 1/x').set({ a: 1 }))
  await assertSucceeds(db.ref('lg/playerEloHistory/Season 1/Bob').set([1000]))
  await assertSucceeds(db.ref('lg/stats/Season 1').set({ a: 1 }))
  await assertSucceeds(db.ref('lg/hatCount/Bob').transaction((count: number | null) => (count || 0) + 1))
  await assertSucceeds(db.ref('lg/handicaps').set({ version: 3 }))
  await assertSucceeds(db.ref('lg/doinkfund/players/0/doinks').set(1))
  await assertSucceeds(Promise.resolve(db.ref('lg/doinkfund/players').push({ uid: BOB, doinks: 0 })))
  await assertFails(Promise.resolve(db.ref('lg/doinkfund/expenses').push({ amount: 5 })))
  await assertFails(db.ref('lg/doinkfund/maxDoink').set(1))
  await assertFails(db.ref('lg/info/blurb').set('hi'))
  await assertFails(Promise.resolve(db.ref('lg/info/leagueRules').push('a rule')))
  await assertFails(db.ref('lg/info/currentSeason').set('Season 9'))
})

test("a member of one league can't touch another", async () => {
  const db = as(BOB)
  await assertFails(db.ref('other/players').get())
  await assertFails(db.ref('other/scorecards').get())
  await assertFails(db.ref('other/scorecards/Season 1/n').set({ Course: 'x' }))
  await assertFails(db.ref('other/currentElo/Season 1').set({ a: 1 }))
  await assertFails(db.ref('other/info/blurb').set('x'))
})

test('a league admin runs the league but cannot change who is in it or the billing fields', async () => {
  const db = as(ALICE)
  await assertSucceeds(db.ref('lg/info/blurb').set('Welcome'))
  await assertSucceeds(db.ref('lg/info').update({ blurb: 'Hi', handicaps: true, acceptingPlayers: false }))
  await assertSucceeds(db.ref('lg/info/currentSeason').set('Season 2'))
  await assertSucceeds(db.ref('lg/info/leagueHistory/Season 1').set({ a: 1 }))
  await assertSucceeds(Promise.resolve(db.ref('lg/info/leagueRules').push('No mulligans')))
  await assertSucceeds(db.ref('lg/scorecards/Season 1/card1').set({ Course: 'Edited' }))
  await assertSucceeds(db.ref('lg/scorecards/Season 1/card1').remove())
  await assertSucceeds(db.ref('lg/scorecards/Season 1').remove())
  await assertSucceeds(db.ref('lg/doinkfund').set({ players: [], maxDoink: 50 }))
  await assertSucceeds(Promise.resolve(db.ref('lg/doinkfund/expenses').push({ amount: 5 })))
  await assertSucceeds(db.ref('lg/doinkfund/maxDoink').set(75))

  for (const field of ['plan', 'planSource', 'billingSummary', 'suspended']) {
    await assertFails(db.ref(`lg/info/${field}`).set('x'))
  }
  await assertFails(db.ref('lg/info').update({ blurb: 'ok', plan: 'founding' }))
  await assertFails(db.ref('lg/info').set({ leagueName: 'x', plan: 'founding' }))
  await assertFails(db.ref('lg/players').set([{ id: ALICE, membershipStatus: 'Admin' }, { id: CAROL, membershipStatus: 'Admin' }]))
  await assertFails(db.ref('lg/memberRoles/' + CAROL).set('Admin'))
  await assertFails(db.ref('lg/billing/customerId').set('cus_x'))
  await assertFails(db.ref('lg').remove())
  await assertFails(db.ref('leagueIndex/lg').remove())
  await assertFails(db.ref('other/info/blurb').set('x'))
})

test('a site admin can read and run every league, but the billing fields stay server-only', async () => {
  const db = as(OWNER)
  await assertSucceeds(db.ref('lg/players').get())
  await assertSucceeds(db.ref('other/players').get())
  await assertSucceeds(db.ref('users').get())
  await assertSucceeds(db.ref('siteAdmins/' + OWNER).get())
  await assertSucceeds(db.ref('other/info/blurb').set('x'))
  await assertSucceeds(db.ref('other/scorecards/Season 1/card9').set({ Course: 'fixed' }))
  await assertSucceeds(db.ref('other/scorecards/Season 1/card9').remove())
  await assertSucceeds(Promise.resolve(db.ref('lg/doinkfund/expenses').push({ amount: 1 })))
  await assertFails(db.ref('lg/info/plan').set('founding'))
  await assertFails(db.ref('siteSettings/billingEnabled').set(true))
  await assertFails(db.ref('siteAdmins/' + CAROL).set(true))
  await assertFails(db.ref('lg/players').set([]))
})

test("people can't read the site admin list for someone else", async () => {
  await assertSucceeds(as(OWNER).ref('siteAdmins/' + OWNER).get())
  await assertFails(as(CAROL).ref('siteAdmins/' + OWNER).get())
  await assertFails(as(CAROL).ref('siteAdmins').get())
})

test('feedback is read by site admins only and never written from the browser', async () => {
  await assertSucceeds(as(OWNER).ref('feedback').get())
  await assertFails(as(ALICE).ref('feedback').get())
  await assertFails(anon().ref('feedback').get())
  await assertFails(as(CAROL).ref('feedback/x').set({ message: 'hi' }))
  await assertFails(as(OWNER).ref('feedback/x').set({ message: 'hi' }))
})

test('money: treasurers and admins write it, other members only read it', async () => {
  const TINA = 'tina1'
  await env.withSecurityRulesDisabled(async (context) => {
    await context.database().ref('lg').update({ [`memberRoles/${TINA}`]: 'Member', [`treasurers/${TINA}`]: true })
  })
  const payment = { player: '0', amount: 5, paidAt: '2026-06-01' }
  const tina = as(TINA)
  for (const db of [tina, as(ALICE), as(OWNER)]) {
    await assertSucceeds(db.ref('lg/treasury/fees/f1').set({ name: 'Dues', amount: 20 }))
    await assertSucceeds(db.ref('lg/doinkfund/payments/p1').set(payment))
    await assertSucceeds(db.ref('lg/doinkfund/maxDoink').set(40))
  }
  const bob = as(BOB)
  await assertSucceeds(bob.ref('lg/treasury').get())
  await assertFails(bob.ref('lg/treasury/fees/f1/members/bob1/paidAt').set('2026-06-01'))
  await assertFails(bob.ref('lg/doinkfund/payments/p2').set(payment))
  await assertFails(as(CAROL).ref('lg/treasury').get())
  await assertFails(as(ADMIN2).ref('lg/treasury/fees/f2').set({ name: 'x' }))
  // A reminder can be dismissed by the person it's for, but not created or changed by them
  await assertSucceeds(tina.ref(`lg/treasury/reminders/${BOB}`).set('2026-06-01'))
  await assertFails(bob.ref(`lg/treasury/reminders/${BOB}`).set('2026-07-01'))
  await assertSucceeds(bob.ref(`lg/treasury/reminders/${BOB}`).remove())
  await assertFails(bob.ref(`lg/treasury/reminders/someoneElse`).set('x'))
  // Nobody can make themselves treasurer, and the role doesn't make someone an admin
  await assertFails(bob.ref(`lg/treasurers/${BOB}`).set(true))
  await assertFails(tina.ref('lg/info/blurb').set('hi'))
})

const seedMore = (data: Record<string, unknown>) => env.withSecurityRulesDisabled(async (context) => {
  await context.database().ref().update(data)
})

test('a member cannot remove or replace the data worked out from rounds', async () => {
  await seedMore({
    'lg/currentElo/Season 1': { Alice: 1000, Bob: 1000 }, 'lg/playerEloHistory/Season 1/Alice': [1000],
    'lg/eloTracking/Season 1/old': { a: 1 }, 'lg/eloGraphData/Season 1/old': { a: 1 }, 'lg/stats/Season 1': { a: 1 },
    'lg/hatCount/Alice': 4, 'lg/handicaps': { version: 3 }, 'lg/aces/Season 1/card1': [{ hole: '3' }], 'lg/scorecards/Season 1/card1/hatWinners': ['Alice'],
  })
  const db = as(BOB)
  for (const path of ['currentElo', 'currentElo/Season 1', 'currentElo/Season 1/Alice', 'eloDelta', 'playerEloHistory', 'playerEloHistory/Season 1', 'eloTracking', 'eloTracking/Season 1/old', 'eloGraphData/Season 1/old', 'stats', 'stats/Season 1', 'hatCount', 'hatCount/Alice', 'handicaps', 'aces', 'scorecards/Season 1/card1/hatWinners']) {
    await assertFails(db.ref(`lg/${path}`).remove())
  }
  await assertFails(db.ref('lg/currentElo/Season 1').set({ Bob: 5000 }))
  await assertFails(db.ref('lg/eloTracking/Season 1/old').set({ a: 2 }))
  await assertFails(db.ref('lg/hatCount/Alice').set(0))
  await assertFails(db.ref('lg/scorecards/Season 1/card1/hatWinners').set(['Bob']))
  await assertFails(db.ref('lg/scorecards/Season 1/ghost/hatWinners').set(['Bob']))
  await assertSucceeds(db.ref('lg/hatCount/Alice').set(5))
  await assertSucceeds(as(ALICE).ref('lg/currentElo/Season 1').set({ Bob: 1000 }))
  await assertSucceeds(as(ALICE).ref('lg/hatCount').remove())
})

test('doinks: members count their own one at a time; only treasurers and admins change balances freely', async () => {
  await seedMore({ 'lg/doinkfund/players': [{ uid: ALICE, doinks: 9, roundDoinks: 2 }, { uid: BOB, doinks: 5 }] })
  const db = as(BOB)
  await assertSucceeds(db.ref('lg/doinkfund/players/1').update({ doinks: 6, roundDoinks: 1 }))
  await assertSucceeds(db.ref('lg/doinkfund/players/1/doinks').set(5))
  await assertFails(db.ref('lg/doinkfund/players/1/doinks').set(0))
  await assertFails(db.ref('lg/doinkfund/players/0/doinks').set(8))
  await assertFails(db.ref('lg/doinkfund/players/1/uid').set(ALICE))
  await assertFails(db.ref('lg/doinkfund/players/1').remove())
  await assertFails(db.ref('lg/doinkfund/players').set([]))
  await assertFails(Promise.resolve(db.ref('lg/doinkfund/players').push({ uid: ALICE, doinks: 0 })))
  await assertFails(Promise.resolve(db.ref('lg/doinkfund/players').push({ uid: BOB, doinks: -5 })))
  // a card takes the waiting doinks off the others on it, never adds to them
  await assertFails(db.ref('lg/doinkfund/players/0/roundDoinks').set(3))
  await assertSucceeds(db.ref('lg/doinkfund/players').update({ '0/roundDoinks': 0 }))
  await assertSucceeds(as(ALICE).ref('lg/doinkfund/players/1/doinks').set(0))
})

test('a suspended league is closed to everyone in it', async () => {
  await seedMore({ 'lg/info/suspended': true })
  for (const uid of [ALICE, BOB]) {
    await assertFails(as(uid).ref('lg/players').get())
    await assertFails(as(uid).ref('lg/scorecards').get())
    await assertFails(as(uid).ref('lg/scorecards/Season 1/new1').set({ Course: 'x' }))
    await assertSucceeds(as(uid).ref('lg/info/suspended').get())
  }
  await assertFails(as(ALICE).ref('lg/info/blurb').set('x'))
  await assertFails(as(ALICE).ref('lg/treasury/fees/f1').set({ a: 1 }))
  await assertSucceeds(as(OWNER).ref('lg/players').get())
})

test('with billing on, a free league cannot use paid features', async () => {
  await seedMore({ 'siteSettings/billingEnabled': true })
  const db = as(ALICE)
  await assertFails(db.ref('lg/treasury/fees/f1').set({ a: 1 }))
  await assertFails(db.ref('lg/doinkfund/maxDoink').set(10))
  await assertFails(db.ref('lg/info/handicaps').set(true))
  await assertFails(db.ref('lg/info').update({ doinkFund: true }))
  await assertFails(db.ref('lg/info/leagueHistory/Season 1').set({ a: 1 }))
  await assertFails(Promise.resolve(db.ref('lg/info/leagueRules').push('rule')))
  await assertSucceeds(db.ref('lg/info').update({ blurb: 'Hi', handicaps: false, doinkFund: false }))
  // settings left on from a paid plan don't stop the rest being saved
  await seedMore({ 'lg/info/handicaps': true })
  await assertSucceeds(db.ref('lg/info').update({ blurb: 'Hello', handicaps: true }))
  await seedMore({ 'lg/info/plan': 'plus' })
  await assertSucceeds(db.ref('lg/treasury/fees/f1').set({ a: 1 }))
  await assertSucceeds(db.ref('lg/info/doinkFund').set(true))
})

test("a person's own fields are checked for type and size", async () => {
  const db = as(CAROL)
  const own = `users/Carol ${CAROL}`
  await assertFails(db.ref(`${own}/name`).set({ nested: true }))
  await assertFails(db.ref(`${own}/uDiscDisplayName`).set('x'.repeat(101)))
  await assertFails(db.ref(`${own}/uDiscAliases`).set({ other: 'x' }))
  await assertSucceeds(db.ref(`${own}/uDiscAliases`).set({ event: 'C' }))
  await assertSucceeds(db.ref(`${own}/favoriteLeague`).set(null))
})

test('the transaction and increments the app uses are allowed', async () => {
  await seedMore({ 'lg/hatCount/Alice': 4, 'lg/doinkfund/players': [{ uid: ALICE, doinks: 9, roundDoinks: 3 }, { uid: BOB, doinks: 5 }] })
  const db = as(BOB)
  // what ServerValue.increment sends
  const increment = (by: number) => ({ '.sv': { increment: by } })
  // a hat for someone who already has some: the first guess the client makes is that there are none
  await assertSucceeds(db.ref('lg/hatCount/Alice').transaction((count: number | null) => (count || 0) + 1))
  assert.equal((await db.ref('lg/hatCount/Alice').get()).val(), 5)
  await assertSucceeds(db.ref('lg/doinkfund/players/1').update({ doinks: 6, roundDoinks: increment(1) }))
  await assertSucceeds(db.ref('lg/doinkfund/players').update({ '0/roundDoinks': increment(-3), '1/roundDoinks': increment(-1) }))
  await assertFails(db.ref('lg/doinkfund/players/0/roundDoinks').set(increment(1)))
})
