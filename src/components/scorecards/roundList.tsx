import { useEffect, useRef, useState } from 'react'
import { Accordion, AccordionSummary, AccordionDetails } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import RoundScoreboard from './roundScoreboard'
import MobileRound, { type RoundPlayer } from './mobileRound'
import HandicapBoard from './handicapBoard'
import { formatHandicap, handicapsForRound, type CardHandicaps } from '../../services/handicapService'
import type { CardPlayer, HandicapEntry, StoredCard } from '../../types'

const getCoursePar = (players: CardPlayer[]): CardPlayer | undefined => players[players.map(e => e.player).indexOf("Par")]

// Players best score first: by `score` when given, otherwise by total
const sortPlayers = <T extends CardPlayer>(players: T[], score: (player: T) => number = player => Number(player.total)): T[] => players
  .filter(e => e.player !== "Par")
  .sort((a, b) => score(a) - score(b))

// For rounds played with handicaps applied in UDisc: each player's handicap going into the round ("–" on their first
// league round, which counts as E) and their total with it added
const withHandicaps = (players: CardPlayer[], cardHandicaps: Record<string, Pick<HandicapEntry, "handicap">>) => players.map(player => {
  const handicap = cardHandicaps[player.player]?.handicap
  const hasHandicap = Number.isFinite(handicap)
  return { ...player, handicap: hasHandicap ? formatHandicap(handicap) : "–", adjustedTotal: Number(player.total) + (hasHandicap ? handicap : 0) }
})

export interface RoundDetailsProps {
  round: StoredCard
  cardHandicaps?: Record<string, Pick<HandicapEntry, "handicap">>
}

// One round's results: the full hole table on wide screens, the tappable leaderboard on phones.
// `cardHandicaps` (from buildHandicaps byCard) is set for leagues that use handicaps. Usually it adds the handicapped
// standings below the scorecard; for a card added with "Handicap applied" the scorecard gets Handicap and Adjusted
// Total columns instead, and is ranked by the adjusted total.
export function RoundDetails ({ round, cardHandicaps }: RoundDetailsProps) {
  const coursePar = getCoursePar(round.Players)
  const handicapColumns = Boolean(cardHandicaps && round.handicapsApplied)
  const players: RoundPlayer[] = handicapColumns && cardHandicaps
    ? sortPlayers(withHandicaps(round.Players, cardHandicaps), player => player.adjustedTotal)
    : sortPlayers(round.Players)
  return (
    <>
      <div className="desktopView">
        <RoundScoreboard players={players} coursePar={coursePar} parTotal={round.Par} handicapColumns={handicapColumns} />
      </div>
      <div className="mobileView">
        <MobileRound players={players} coursePar={coursePar} parTotal={round.Par} handicapColumns={handicapColumns} />
      </div>
      {cardHandicaps && !handicapColumns && <HandicapBoard players={round.Players} cardHandicaps={cardHandicaps} par={round.Par} />}
    </>
  )
}

// A round with the key it is saved under, which a link can point at
export type KeyedRound = StoredCard & { key?: string }

export interface RoundListProps {
  rounds: KeyedRound[]
  // The saved key of a round to open and scroll to (from a link)
  openKey?: string | null
  handicaps?: Record<string, CardHandicaps> | null
}

// Collapsed list of rounds; each round expands into the desktop table or the mobile leaderboard.
// `rounds` is an array of scorecards already sorted the way it should be shown.
// `handicaps` is buildHandicaps' byCard, for leagues that use handicaps.
export default function RoundList ({ rounds, handicaps, openKey }: RoundListProps) {
  const [expanded, setExpanded] = useState<string | number | false>(false)
  const opened = useRef<string | null>(null)

  // The round a link points at is opened once it has loaded
  useEffect(() => {
    if (!openKey || opened.current === openKey) return
    const index = rounds.findIndex(round => round.key === openKey)
    if (index === -1) return
    opened.current = openKey
    const panel = rounds[index].id || index
    setExpanded(panel)
    setTimeout(() => document.getElementById(`round-${panel}-header`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150)
  }, [openKey, rounds])

  return (
    <>
      {rounds.map((round, index) => {
        const panel = round.id || index
        return (
          <Accordion key={panel} expanded={expanded === panel} onChange={(event, isExpanded) => setExpanded(isExpanded ? panel : false)}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />} aria-controls={`round-${panel}-content`} id={`round-${panel}-header`}>
              <p><strong>{round.Course}</strong>: {round.Layout} - {round.Date.slice(0, round.Date.indexOf(" "))}</p>
            </AccordionSummary>
            <AccordionDetails>
              <RoundDetails round={round} cardHandicaps={handicapsForRound(round, handicaps)} />
            </AccordionDetails>
          </Accordion>
        )
      })}
    </>
  )
}
