import { useState } from 'react'
import { Accordion, AccordionSummary, AccordionDetails, Alert, Button, Snackbar } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { Link } from 'react-router-dom'
import { useLeague } from '../../context/leagueContext'
import FeedbackDialog from './feedbackDialog'
import './faq.scss'

// Each answer is JSX so it can link to the pages it talks about
const SECTIONS = [
  {
    title: "Getting started",
    questions: [
      {
        q: "What is Disc Golf Manager?",
        a: <>DGM runs a disc golf league in one place: paste in your UDisc scorecards and it keeps the scores, player stats, rankings (Elo or bag tags), doink fund and season history up to date. See <Link to="/about">About DGM</Link> for the full story.</>,
      },
      {
        q: "How do I sign up?",
        a: "Use Log In at the top of the page and sign in with Google. The first time, you'll be asked for your UDisc display name so your rounds can be matched to you.",
      },
      {
        q: "How do I join a league?",
        a: <>Open your <Link to="/dashboard">Dashboard</Link> and search for the league. Your request shows as Pending until a league admin approves it, and you can't add scorecards or see the league's pages until then.</>,
      },
      {
        q: "How do I start my own league?",
        a: <>Create one from your <Link to="/dashboard">Dashboard</Link>. You become its admin and can invite players, approve members and hand out admin rights. DGM is in beta, so if you'd like it for your league, fill out the interest form on the <Link to="/about">About page</Link>.</>,
      },
      {
        q: "I joined a league but the pages say I'm not in one.",
        a: "Your membership is probably still Pending. Ask a league admin to approve you.",
      },
    ],
  },
  {
    title: "Adding scorecards",
    questions: [
      {
        q: "How do I add a round?",
        a: <>Open the round in the UDisc mobile app, tap the menu and choose "Export to CSV", then copy the data and paste it into <Link to="/add">Add Scorecard</Link>. DGM reads the course, layout, date, pars and everyone's scores, then updates the rankings.</>,
      },
      {
        q: "What's the difference between the two ways to add a card?",
        a: "Pasting a regular UDisc export is the preferred way. The league CSV option is for league matches: UDisc's Scoring-tab export doesn't include course details, so you enter the course, layout and hole pars yourself.",
      },
      {
        q: "My card says the input isn't valid.",
        a: "Paste the whole export, starting with the PlayerName header row. Partial copies and screenshots won't work. If that still doesn't work, fill out the submit and issue form on the bottom of this page.",
      },
      {
        q: "A player on my card was saved under a different name.",
        a: <>UDisc can export a different name for the same person in a league round or an event. Each player can save those alternate names on their <Link to="/dashboard">Dashboard</Link> profile, and league admins can add them in Manage League, under players. Rounds are then saved under the player's normal UDisc display name. Capital letters and extra spaces don't matter.</>,
      },
      {
        q: "We played in several groups. How do we add one round?",
        a: <>Use <Link to="/rounds">Scheduled Rounds</Link>. A league admin creates a round, with an optional deadline, and each group pastes its UDisc export into it using Add Card to Round. Nothing is scored yet. When an admin locks the round, or the deadline passes and an admin locks it, all the cards are combined and scored as one round.</>,
      },
      {
        q: "Why did a scheduled round fail to score?",
        a: "All the cards in a round must be the same course, layout and number of holes, and a player can only be on one card. The round stays locked and shows the reason. An admin can remove the problem card and choose Try Scoring Again. Admins can also delete a round, or remove a deadline to keep it open.",
      },
      {
        q: "What does \"Handicap applied\" mean?",
        a: "Tick it if the scores in your UDisc export already include handicaps, so the card isn't handicapped a second time on the scorecards page. A scheduled round only counts as handicapped if every card in it was ticked.",
      },
      {
        q: "What does \"(Off-Season)\" mean on a round?",
        a: "While a league is in off-season mode, new rounds are saved but don't change the season's rankings, whether the league ranks by Elo or bag tags. They still count toward handicaps.",
      },
      {
        q: "I entered a wrong score. Can it be fixed?",
        a: "Yes. A league admin can edit a round's course, layout and player totals, or delete the round, from Manage League, under rounds. Rankings for the whole season are recalculated afterwards, which takes a moment.",
      },
    ],
  },
  {
    title: "Rankings & handicaps",
    questions: [
      {
        q: "How do the rankings work?",
        a: <>Players have an Elo rating that goes up when they beat expectations on a card and down when they don't, based on the strength of the other players there. Recent rounds count the most. There's a longer explanation at the bottom of the <Link to="/rankings">Rankings</Link> page.</>,
      },
      {
        q: "Can my league rank by bag tags instead of Elo?",
        a: <>Yes. A league admin picks the ranking system in Manage League, under settings. In bag tag mode the <Link to="/rankings">Rankings</Link> page, the home page and Simulate a round all show bag tags instead of Elo. Elo is still worked out behind the scenes, so you can switch back at any time without losing anything.</>,
      },
      {
        q: "How do bag tags work?",
        a: "Every player holds a numbered tag, and tag 1 is the best. After a round, the players on the card put their tags together and hand them back out by finishing order, so the winner takes the lowest number of the group. Players tied on a card keep their tags. A new player starts with the next free number. Off-season rounds don't move tags, and people who have left the league aren't ranked.",
      },
      {
        q: "What do the Previous and Change columns on the bag tag rankings mean?",
        a: "Previous is the tag each player held before the latest round, and Change is how many places they moved: green arrows are up towards tag 1, red are down, and a player on their first round shows as New. Tap a player to see their tag round by round.",
      },
      {
        q: "Can I compare Elo and bag tag rankings?",
        a: "Yes, with the Plus plan. The rankings page shows a table with each player's bag tag, Elo rank and rating side by side, and how many places apart the two are.",
      },
      {
        q: "Why did my ranking change when I didn't play?",
        a: "Ratings move when anyone's round is added, edited or deleted, because every round builds on the ones before it. Correcting an old card recalculates everything after it.",
      },
      {
        q: "What are the arrows next to the ratings?",
        a: "They show how much a player's rating changed on the latest round, with bigger arrows for bigger jumps or drops. In bag tag mode they show how many places the tag moved instead.",
      },
      {
        q: "What are handicaps?",
        a: "If your league turns them on, a handicap is a starting score that puts your good rounds at about par, so everyone can compete on the same card. It's the average of your best 8 differentials out of your last 20 rounds, where a differential is strokes over par per hole. That lets 9, 18 and 27 hole layouts be compared. It carries across seasons, and one round is enough to get one.",
      },
      {
        q: "Can I see how a round would change the rankings first?",
        a: "Yes. League members can use Simulate a round from the Dashboard. Enter par, the number of holes and a few scores, and it shows where everyone would land, using Elo or bag tags depending on your league's ranking system. Only current members are listed, nothing is saved, and you can share the results as an image.",
      },
    ],
  },
  {
    title: "Doinks, aces & extras",
    questions: [
      {
        q: "What counts as a doink?",
        a: <>A throw from a tee or fairway that hits the trunk or a major limb of a mostly vertical tree and lands behind the middle of the tree. Hitting the ground first doesn't count, and neither does a disc in the woods past the first row of trees. If most witnesses say it wasn't a doink, it isn't. The full rules are on the <Link to="/doink">Doink Fund</Link> page.</>,
      },
      {
        q: "How much does a doink cost?",
        a: "$1 each, up to a maximum per player per season. The default is $50, but a league can set its own limit. The fund goes to the league's end-of-season events and course fees, and players settle up before the season ends.",
      },
      {
        q: "How do aces get on the home page?",
        a: "Aces are picked up from the hole-by-hole scores on cards you add, so there's nothing extra to enter.",
      },
      {
        q: "What's a season?",
        a: "Rankings, stats and the doink fund are tracked per season. A league admin starts a new season when it's time, and past seasons stay available under Scorecards and League History.",
      },
    ],
  },
  {
    title: "League treasury",
    questions: [
      {
        q: "What is league treasury tracking?",
        a: "A place to keep track of your league's money: dues and fees and who has paid them, doink collections, and what the league owes players. It's part of the Plus plan. It only keeps records; no money moves through DGM.",
      },
      {
        q: "Who can use it?",
        a: "League admins, and any member an admin makes treasurer from Manage League, under players. Open it with the Treasury button on your Dashboard.",
      },
      {
        q: "How do payment reminders work?",
        a: "A treasurer or admin can remind players with unpaid charges. They see a small note on their next visit, which goes away when they dismiss it or are marked paid. Doinks that haven't been put on a charge aren't included.",
      },
      {
        q: "Can I share an invoice?",
        a: "Yes. In Treasury, select a player on the summary tab and choose Share Invoice. Share Overview does the same for the whole league.",
      },
    ],
  },
  {
    title: "Pricing & plans",
    questions: [
      {
        q: "Does DGM cost anything?",
        a: "The Free plan runs a league's current season at no cost: Elo or bag tag rankings, adding rounds from UDisc, the current season's round history, and starting new seasons whenever you like. Plus is $5/month, or $50/year (two months free), and the price covers the whole league, not each player.",
      },
      {
        q: "What do I get with Plus?",
        a: "Everything in Free, plus opening past seasons' rounds, league history and season-end summaries, handicaps, the doink fund, hat tracking, league treasury tracking, the Elo and bag tag ranking comparison, and your league's own rules and description. A league on Free keeps its past seasons; they're just locked until it upgrades.",
      },
      {
        q: "Is there a free trial?",
        a: <>Yes. A league admin can start a 30-day free trial of Plus from <Link to="/dashboard">Dashboard</Link>, Manage League, billing. If you cancel before the trial ends, you won't be charged and keep Plus until the trial runs out.</>,
      },
      {
        q: "How do I pay, change or cancel?",
        a: "A league admin subscribes from the league's billing page, and payment is handled by Stripe. Once subscribed, use Manage billing there to update your card, see invoices or cancel. A cancelled plan keeps going until the end of what you've paid for. After paying, your plan can take a minute to update.",
      },
      {
        q: "What is a Founding League?",
        a: "One of the first leagues to use DGM. Founding leagues get everything in Plus, free forever. It can't be bought; it's given by the DGM team.",
      },
    ],
  },
  {
    title: "Managing a league",
    questions: [
      {
        q: "How do I approve players or make someone an admin?",
        a: "Open your Dashboard, choose your league, then go to Manage League and the players tab.",
      },
      {
        q: "What can I change in Manage League?",
        a: "League info and settings (name, blurb, icon, ranking system, handicaps, off-season mode and whether you're accepting players), league history and rules, players, doinks and expenses, rounds, and the tournament host. Money is tracked separately, under Treasury on your Dashboard.",
      },
      {
        q: "Who can create or lock a scheduled round?",
        a: <>Only league admins can create, lock, delete or remove cards from a <Link to="/rounds">scheduled round</Link>. Any approved member can add a card while it's open.</>,
      },
      {
        q: "Can I stop new players from asking to join?",
        a: "Yes. Turn off accepting players in the league's settings.",
      },
    ],
  },
]

export default function Faq() {
  const { user } = useLeague()
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [sent, setSent] = useState<string | null>(null)

  return (
    <div className="faqPage">
      <header className="faqBanner">
        <span className="faqEyebrow">Help</span>
        <h1>Frequently Asked Questions</h1>
        <p>How to use Disc Golf Manager, and what the numbers mean.</p>
      </header>

      {SECTIONS.map(section => (
        <section className="faqSection" key={section.title}>
          <h2>{section.title}</h2>
          {section.questions.map(({ q, a }) => (
            <Accordion key={q} disableGutters elevation={0} square className="faqItem">
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>{q}</AccordionSummary>
              <AccordionDetails>{a}</AccordionDetails>
            </Accordion>
          ))}
        </section>
      ))}

      <section className="faqHelp">
        <div>
          <h2>Still stuck?</h2>
          <p>Found a bug or have an idea? Let us know.</p>
        </div>
        {user
          ? <Button variant="contained" onClick={() => setFeedbackOpen(true)}>Send feedback</Button>
          : <p>Log in to send feedback.</p>}
      </section>

      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} onSent={(message: string) => { setFeedbackOpen(false); setSent(message) }} />
      <Snackbar open={Boolean(sent)} autoHideDuration={6000} onClose={() => setSent(null)}>
        <Alert severity="success" onClose={() => setSent(null)}>{sent}</Alert>
      </Snackbar>
    </div>
  )
}
