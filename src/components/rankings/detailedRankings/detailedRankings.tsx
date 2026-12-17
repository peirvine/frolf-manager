import { useMemo } from 'react';
import { Link } from "react-router-dom";
import { Button, Skeleton } from '@mui/material';
import { toBlob } from 'html-to-image';

import { useEloTracking } from '../../../context/leagueData'
import LeagueGate from '../../../context/LeagueGate'
import type { EloTrackingRecord } from '../../../types';

import './detailedRankings.scss'
import useConfirm from '../../confirmDialog/useConfirm'

type Round = Omit<EloTrackingRecord, "id"> & { id: number | string }

const fixed = (value: number | undefined, digits: number): string => (Number.isFinite(value) ? (value as number).toFixed(digits) : "–")

const formatDate = (dateAdded: string | undefined): string => {
  const date = new Date(dateAdded ?? "")
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function StatTile ({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="drStat">
      <span className="drStatLabel">{label}</span>
      <strong className="drStatValue">{value}</strong>
      <small>{hint}</small>
    </div>
  )
}

function RoundCard ({ round, onShare }: { round: Round; onShare: (roundId: string) => void }) {
  const players = Object.entries(round.Players || {}).sort((a, b) => b[1] - a[1])

  return (
    <section className="drRound">
      <div id={String(round.id)} className="drCapture">
        <header>
          <h3>{round.Course}</h3>
          <span>{[round.Layout, formatDate(round.dateAdded)].filter(Boolean).join(" · ")}</span>
        </header>

        <div className="drStats">
          <StatTile label="Avg Elo" value={fixed(round.averageEloOfPlayers, 1)} hint="of players present" />
          <StatTile label="Card Average" value={fixed(round.cardAverage, 2)} hint="strokes" />
          <StatTile label="Strokes / Hole" value={fixed(round.strokesPerHole, 2)} hint="card average" />
          <StatTile label="Points / Throw" value={fixed(round.pointsPerThrow, 2)} hint="Elo per stroke" />
        </div>

        <h4>Player Round Elo</h4>
        <ol className="drPlayers">
          {players.map(([name, elo], index) => (
            <li key={name}>
              <span className={`drRank rank${Math.min(index + 1, 4)}`}>{index + 1}</span>
              <span className="drPlayerName">{name}</span>
              <strong>{fixed(elo, 1)}</strong>
            </li>
          ))}
        </ol>
      </div>
      <Button className="drShare" variant="contained" onClick={() => onShare(String(round.id))}>Share Stats</Button>
    </section>
  )
}

export default function DetailedRankings() {
  const { notify, confirmDialog } = useConfirm()
  const { value: data, loaded } = useEloTracking()

  const getImage = async (roundId: string) => {
      const roundDiv = document.getElementById(roundId);
      if (!roundDiv) return
      const newFile = await toBlob(roundDiv, { cacheBust: true, backgroundColor: '#fff' });
      if (!newFile) return
      // Title/text are left out on purpose: with them, "Copy" on mobile copies the text instead of the image
      const data: ShareData = {
        files: [
          new File([newFile], "frolfStats.png", {
            type: newFile.type
          })
        ],
      };
      try {
        if (!navigator.canShare(data)) {
          notify("Can't share", "This is an error with the site, sorry.");
        }
        await navigator.share(data);
      } catch (err) {
        // Sharing was cancelled or isn't available; nothing to do
      }
    }

  const rounds = useMemo((): Round[] => Object.entries(data || {})
    .sort(([, a], [, b]) => new Date(b.dateAdded ?? "").getTime() - new Date(a.dateAdded ?? "").getTime())
    .map(([key, value]) => ({ ...value, id: value.id || key })), [data])

  return (
    <div className="detailedRankings">
      <Link to={`/rankings`}>Back to rankings</Link>
      <h1>Detailed Season Stats</h1>
      <p className="drIntro">
        How the Elo was calculated for each round this season. The Elo listed is the player's Elo for that round, not their current Elo.
      </p>
      <LeagueGate>
      {!loaded && (
        <>
          <Skeleton variant="rounded" animation="wave" height={220} />
          <Skeleton variant="rounded" animation="wave" height={220} style={{ marginTop: 16 }} />
        </>
      )}
      {loaded && rounds.length === 0 && <i>No rounds have been calculated this season yet.</i>}
      {rounds.map(round => <RoundCard key={round.id} round={round} onShare={getImage} />)}
      </LeagueGate>
      {confirmDialog}
    </div>
  );
}
