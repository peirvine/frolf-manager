// Writes database.rules.json. The role checks repeat in many places, so they're written once here.
//
// Who can do what:
//  - Anyone, signed in or not: read siteSettings (the pricing page needs billingEnabled before sign-in).
//  - Signed in: read leagueIndex and any league's info (to find a league to join); read and change the safe fields of
//    their own user record.
//  - League members: read their league; add scorecards; write the Elo, stats, hat, handicap and doink-player data the
//    app works out as rounds are added.
//  - League admins: also change a league's info (except the billing fields), edit or delete scorecards, run the doink fund.
//  - Treasurers (a flag some members hold) and league admins: dues and fees, and the doink fund with its payments.
//  - Site admins: all of the above in every league, and read the siteAdmins list and the feedback people send in.
//  - Nobody from the browser: who is a member, admin or treasurer (players, memberRoles, treasurers), site admins, the siteAdmin flag, a
//    user's league list, billing and plan fields. Those change only through the Cloud Functions, which use the admin
//    SDK and skip these rules.

import fs from 'node:fs'
import path from 'node:path'

const SITE_ADMIN = "root.child('siteAdmins').child(auth.uid).val() === true"
const MEMBER = "root.child($league).child('memberRoles').child(auth.uid).exists()"
const ADMIN = "root.child($league).child('memberRoles').child(auth.uid).val() === 'Admin'"

const TREASURER = "root.child($league).child('treasurers').child(auth.uid).val() === true"
const ROUND = "root.child($league).child('futureRounds').child($round)"
const signedIn = "auth != null"
const member = `${signedIn} && (${MEMBER} || ${SITE_ADMIN})`
const admin = `${signedIn} && (${ADMIN} || ${SITE_ADMIN})`
const money = `${signedIn} && (${ADMIN} || ${TREASURER} || ${SITE_ADMIN})`
const ownRecord = `${signedIn} && $key.endsWith(' ' + auth.uid)`

// Fields of a user's own record they may write themselves
const OWN_FIELDS = ['name', 'uDiscDisplayName', 'uDiscAliases', 'favoriteLeague', 'uid', 'email', 'authProvider']
// Fields of a league's info only the Cloud Functions write
const SERVER_INFO_FIELDS = ['plan', 'planSource', 'billingSummary', 'suspended']
// Everything a league's members' browsers write as rounds are added
const MEMBER_NODES = ['eloTracking', 'playerEloHistory', 'currentElo', 'eloDelta', 'eloGraphData', 'stats', 'hatCount', 'handicaps', 'aces', 'acesIndexed']

const isOneOf = (name: string, list: string[]): string => list.map(field => `${name} === '${field}'`).join(' || ')

export const rules = {
  rules: {
    siteSettings: { '.read': true },
    siteAdmins: { $uid: { '.read': `${signedIn} && auth.uid === $uid` } },
    leagueIndex: { '.read': signedIn },
    // Written only by the submitFeedback function
    feedback: { '.read': `${signedIn} && ${SITE_ADMIN}` },
    users: {
      '.read': `${signedIn} && ${SITE_ADMIN}`,
      // The key is "<name> <uid>": people read and edit their own record, and only the safe parts of it
      $key: {
        '.read': ownRecord,
        $field: { '.write': `${ownRecord} && (${isOneOf('$field', OWN_FIELDS)})` },
        // A named child replaces the $field rule for that key, so these repeat the write rule
        uid: { '.write': ownRecord, '.validate': 'newData.val() === auth.uid' },
        email: { '.write': ownRecord, '.validate': 'newData.val() === auth.token.email' },
      },
    },
    $league: {
      '.read': member,
      info: {
        '.read': signedIn,
        $field: { '.write': `${admin} && !(${isOneOf('$field', SERVER_INFO_FIELDS)})` },
      },
      scorecards: {
        $season: {
          '.write': admin,
          // Members add a round; changing or deleting one is for admins. The hat winners are filled in right after.
          $card: {
            '.write': `${member} && !data.exists()`,
            hatWinners: { '.write': member },
          },
        },
      },
      // Rounds set up ahead of time: admins run them, members add cards while a round is open and before its deadline
      futureRounds: {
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
        '.write': money,
        // People may dismiss their own payment reminder, and nothing else
        reminders: { $uid: { '.write': `${signedIn} && auth.uid === $uid && !newData.exists()` } },
      },
      doinkfund: {
        '.write': money,
        players: { '.write': member },
      },
      ...Object.fromEntries(MEMBER_NODES.map(node => [node, { '.write': member }])),
    },
  },
}

if (import.meta.main) {
  fs.writeFileSync(path.join(import.meta.dirname, '..', 'database.rules.json'), JSON.stringify(rules, null, 2) + '\n')
  console.log('Wrote database.rules.json')
}
