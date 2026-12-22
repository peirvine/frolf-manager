// Writes database.rules.json. The role checks repeat in many places, so they're written once here.
//
// Who can do what:
//  - Anyone, signed in or not: read siteSettings (the pricing page needs billingEnabled before sign-in).
//  - Signed in: read leagueIndex and the few fields of a league needed to find and join it; read and change the safe
//    fields of their own user record.
//  - League members: read their league (not its Stripe ids); add scorecards; write the Elo, stats, hat and handicap
//    data the app works out as rounds are added, one entry at a time, without removing anything; join the doink fund
//    and count their own doinks one at a time.
//  - League admins: also change a league's info (except the billing fields), edit or delete scorecards, run the doink fund.
//  - Treasurers (a flag some members hold) and league admins: dues and fees, and the doink fund with its payments.
//  - Site admins: all of the above in every league, and read the siteAdmins list and the feedback people send in.
//  - Nobody in a suspended league but site admins. With site billing on, paid features need a paid plan.
//  - Nobody from the browser: who is a member, admin or treasurer (players, memberRoles, treasurers), site admins, the
//    siteAdmin flag, a user's league list, billing and plan fields, the audit log. Those change only through the Cloud
//    Functions, which use the admin SDK and skip these rules.

import fs from 'node:fs'
import path from 'node:path'

const SITE_ADMIN = "root.child('siteAdmins').child(auth.uid).val() === true"
const MEMBER = "root.child($league).child('memberRoles').child(auth.uid).exists()"
const ADMIN = "root.child($league).child('memberRoles').child(auth.uid).val() === 'Admin'"
const TREASURER = "root.child($league).child('treasurers').child(auth.uid).val() === true"
const NOT_SUSPENDED = "root.child($league).child('info').child('suspended').val() !== true"
const PLAN = "root.child($league).child('info').child('plan').val()"
const ROUND = "root.child($league).child('futureRounds').child($round)"

const signedIn = "auth != null"
const member = `${signedIn} && ((${MEMBER} && ${NOT_SUSPENDED}) || ${SITE_ADMIN})`
const admin = `${signedIn} && ((${ADMIN} && ${NOT_SUSPENDED}) || ${SITE_ADMIN})`
const money = `${signedIn} && (((${ADMIN} || ${TREASURER}) && ${NOT_SUSPENDED}) || ${SITE_ADMIN})`
// Whether the league may use paid features (see src/services/plans.ts)
const paid = `(root.child('siteSettings').child('billingEnabled').val() !== true || ${PLAN} === 'plus' || ${PLAN} === 'founding' || ${SITE_ADMIN})`
const ownRecord = `${signedIn} && $key.endsWith(' ' + auth.uid)`

// Fields of a user's own record they may write themselves
const OWN_FIELDS = ['name', 'uDiscDisplayName', 'uDiscAliases', 'favoriteLeague', 'uid', 'email', 'authProvider']
// Fields of a league's info only the Cloud Functions write
const SERVER_INFO_FIELDS = ['plan', 'planSource', 'billingSummary', 'suspended']
// The only parts of a league's info someone outside it can read
const PUBLIC_INFO_FIELDS = ['acceptingPlayers', 'icon', 'currentSeason', 'suspended']

const isOneOf = (name: string, list: string[]): string => list.map(field => `${name} === '${field}'`).join(' || ')
const text = (max: number): string => `newData.isString() && newData.val().length <= ${max}`
// Turning a paid feature on needs a paid plan; saving it unchanged or turning it off doesn't
const paidSwitch = { '.validate': `newData.val() !== true || data.val() === true || ${paid}` }
const paidEntry = { '.validate': `data.val() === newData.val() || ${paid}` }

// Members add and update one entry at a time, so they can't remove anything or replace a whole season
const entry = (extra: Record<string, unknown> = {}) => ({ '.write': `${member} && newData.exists()`, ...extra })
const newEntry = { '.write': `${member} && !data.exists() && newData.exists()` }
// A node members can read, that admins have the run of and members only as `members` says
const node = (members: Record<string, unknown>) => ({ '.read': member, '.write': admin, ...members })

const OWN_PLAYER = "data.parent().child('uid').val() === auth.uid"

export const rules = {
  rules: {
    siteSettings: { '.read': true },
    siteAdmins: { $uid: { '.read': `${signedIn} && auth.uid === $uid` } },
    leagueIndex: { '.read': signedIn },
    // Written only by the submitFeedback function
    feedback: { '.read': `${signedIn} && ${SITE_ADMIN}` },
    auditLog: { '.read': `${signedIn} && ${SITE_ADMIN}` },
    users: {
      '.read': `${signedIn} && ${SITE_ADMIN}`,
      // The key is "<name> <uid>": people read and edit their own record, and only the safe parts of it
      $key: {
        '.read': ownRecord,
        $field: { '.write': `${ownRecord} && (${isOneOf('$field', OWN_FIELDS)})` },
        // A named child replaces the $field rule for that key, so these repeat the write rule
        uid: { '.write': ownRecord, '.validate': 'newData.val() === auth.uid' },
        email: { '.write': ownRecord, '.validate': 'newData.val() === auth.token.email' },
        name: { '.write': ownRecord, '.validate': text(200) },
        uDiscDisplayName: { '.write': ownRecord, '.validate': text(100) },
        uDiscAliases: {
          '.write': ownRecord,
          '.validate': 'newData.hasChildren()',
          league: { '.validate': text(100) },
          event: { '.validate': text(100) },
          $other: { '.validate': false },
        },
        favoriteLeague: { '.write': ownRecord, '.validate': text(60) },
        authProvider: { '.write': ownRecord, '.validate': text(40) },
      },
    },
    // Each part of a league grants its own reading: a rule here would cover everything in it, Stripe ids included
    $league: {
      info: {
        '.read': `${signedIn} && (${MEMBER} || ${SITE_ADMIN})`,
        $field: { '.write': `${admin} && !(${isOneOf('$field', SERVER_INFO_FIELDS)})` },
        ...Object.fromEntries(PUBLIC_INFO_FIELDS.map(field => [field, {
          '.read': signedIn,
          ...(SERVER_INFO_FIELDS.includes(field) ? {} : { '.write': admin }),
        }])),
        leagueName: { '.write': admin, '.validate': text(100) },
        blurb: { '.write': admin, '.validate': text(10000) },
        doinkFund: { '.write': admin, ...paidSwitch },
        handicaps: { '.write': admin, ...paidSwitch },
        leagueRules: { '.write': admin, $rule: paidEntry },
        leagueHistory: { '.write': admin, $season: { '.validate': `newData.val() === data.val() || ${paid}` } },
      },
      players: { '.read': member },
      memberRoles: { '.read': member },
      treasurers: { '.read': member },
      // Members add a round; changing or deleting one is for admins. The hat winners are filled in once, right after.
      scorecards: {
        '.read': member,
        $season: {
          '.write': admin,
          $card: {
            ...newEntry,
            '.validate': "newData.hasChild('Course')",
            hatWinners: { '.write': `${member} && !data.exists()` },
          },
        },
      },
      // Rounds set up ahead of time: admins run them, members add cards while a round is open and before its deadline
      futureRounds: {
        '.read': member,
        $round: {
          '.write': admin,
          cards: {
            $card: {
              '.write': `${member} && !data.exists() && ${ROUND}.child('status').val() === 'open' && (!${ROUND}.child('deadline').exists() || now < ${ROUND}.child('deadline').val())`,
              '.validate': "data.exists() || !newData.exists() || newData.child('submittedBy').val() === auth.uid",
            },
          },
        },
      },
      // Dues and extra fees, and who has paid them
      treasury: {
        '.read': member,
        '.write': `${money} && ${paid}`,
        // People may dismiss their own payment reminder, and nothing else
        reminders: { $uid: { '.write': `${signedIn} && auth.uid === $uid && !newData.exists()` } },
      },
      doinkfund: {
        '.read': member,
        '.write': `${money} && ${paid}`,
        players: {
          $player: {
            // Joining: themselves, starting from nothing
            '.write': `${member} && ${paid} && !data.exists() && newData.child('uid').val() === auth.uid && newData.child('doinks').val() === 0 && !newData.child('roundDoinks').exists()`,
            // Their own balance, one doink at a time
            doinks: { '.write': `${member} && ${paid} && ${OWN_PLAYER} && newData.isNumber() && newData.val() >= 0 && (data.isNumber() ? (newData.val() - data.val() <= 1 && data.val() - newData.val() <= 1) : (!data.exists() ? newData.val() <= 1 : true))` },
            // Adding a card takes the waiting doinks off everyone on it; only your own can be added to
            roundDoinks: { '.write': `${member} && data.parent().child('uid').exists() && newData.isNumber() && newData.val() >= 0 && ((data.exists() && newData.val() < data.val()) || (${paid} && ${OWN_PLAYER} && newData.val() <= (data.exists() ? data.val() + 1 : 1)))` },
          },
        },
      },
      // Worked out by the browser of whoever adds a round
      currentElo: node({ $season: { $player: entry({ '.validate': 'newData.isNumber()' }) } }),
      eloDelta: node({ $season: { $player: entry({ '.validate': 'newData.isNumber()' }) } }),
      playerEloHistory: node({ $season: { $player: entry() } }),
      eloTracking: node({ $season: { $entry: newEntry } }),
      eloGraphData: node({ $season: { $entry: newEntry } }),
      stats: node({ $season: entry() }),
      // One hat at a time
      hatCount: node({ $player: { '.write': `${member} && newData.isNumber() && newData.val() >= 0 && (data.exists() ? (newData.val() - data.val() <= 1 && data.val() - newData.val() <= 1) : newData.val() <= 1)` } }),
      handicaps: { '.read': member, '.write': `${member} && newData.hasChild('version')` },
      aces: {
        '.read': member,
        // Until the league's list of aces has been built, whoever opens it first builds it
        '.write': `${admin} || (${member} && root.child($league).child('acesIndexed').val() !== true && (newData.exists() || !data.exists()))`,
        $season: { $card: newEntry },
      },
      acesIndexed: { '.read': member, '.write': `${admin} || (${member} && newData.val() === true)` },
    },
  },
}

if (import.meta.main) {
  fs.writeFileSync(path.join(import.meta.dirname, '..', 'database.rules.json'), JSON.stringify(rules, null, 2) + '\n')
  console.log('Wrote database.rules.json')
}
