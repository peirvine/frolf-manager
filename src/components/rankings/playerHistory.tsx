import { Dialog, DialogTitle, DialogContent, IconButton } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine, type TooltipProps } from 'recharts'

import { useHatCounts, useFeatures, usePlayerEloHistory } from '../../context/leagueData'
import { leagueHasHats, timeOf } from '../../services/statsUtils'
import { weightedAverage } from '../../services/eloService'
import { weighting } from '../../services/eloConstants'
import type { EloGraphEntry } from '../../types'

import './rankings.scss'

const round1 = (value: number) => Math.round(value * 10) / 10

export interface HistoryPoint {
  course: string
  date: string
  rating: number
  change: number
  // The Elo earned in that round alone, when it can be found in the player's history
  roundRating?: number
}

// A rating is the weighted average of the rounds up to then, so the round that produced it is the one
// whose history (newest first) averages out to that rating
const findRoundRating = (roundElos: number[], rating: number): number | undefined => {
  // The last entry is the 1000 everyone starts at, not a round
  for (let i = 0; i < roundElos.length - 1; i++) {
    const since = roundElos.slice(i)
    if (Math.abs(weightedAverage(since, weighting.slice(0, since.length)) - rating) < 1e-6) return round1(roundElos[i])
  }
  return undefined
}

// Builds the player's rating after every round they played, oldest first.
// Each graph entry is a snapshot of everyone's rating after a round, so a round the player sat out
// leaves their rating exactly unchanged and is skipped.
export const getPlayerHistory = (eloGraph: Record<string, EloGraphEntry | null> | null | undefined, player: string, roundElos: number[] = []): HistoryPoint[] => {
  const snapshots = Object.values(eloGraph || {})
    .filter((entry): entry is EloGraphEntry => Boolean(entry && entry.holderElo && entry.holderElo[player] !== undefined))
    .sort((a, b) => timeOf(a.date) - timeOf(b.date))

  const history: HistoryPoint[] = []
  let previous = 1000
  snapshots.forEach(entry => {
    const rating = entry.holderElo[player]
    if (rating !== previous) {
      history.push({
        course: entry.course,
        date: String(entry.date).slice(0, 10),
        rating: round1(rating),
        change: round1(rating - previous),
        roundRating: findRoundRating(roundElos, rating)
      })
    }
    previous = rating
  })
  return history
}

function HistoryTooltip ({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload || !payload.length) return null
  const round = payload[0].payload as HistoryPoint
  return (
    <div className="phTooltip">
      <strong>{round.course}</strong>
      <div>{round.date}</div>
      <div>Rating {round.rating}</div>
      {round.roundRating !== undefined && <div>Round rating {round.roundRating}</div>}
    </div>
  )
}

export interface PlayerHistoryProps {
  player: string | null
  eloGraph: Record<string, EloGraphEntry | null> | null | undefined
  league: string | null
  onClose: () => void
}

export default function PlayerHistory ({ player, eloGraph, league, onClose }: PlayerHistoryProps) {
  const { value: hatCounts } = useHatCounts()
  const features = useFeatures()
  const { value: eloHistories } = usePlayerEloHistory()
  const hats = (player && hatCounts?.[player]) || 0

  const history = player ? getPlayerHistory(eloGraph, player, eloHistories?.[player]) : []
  const current = history.length ? history[history.length - 1].rating : null
  const peak = history.length ? Math.max(...history.map(round => round.rating)) : null
  // Oldest on the left, starting from the 1000 everyone is seeded at
  const chartData: HistoryPoint[] = [{ course: "Starting rating", date: "", rating: 1000, change: 0, roundRating: 1000 }, ...history]
  const plotted = history.flatMap(round => round.roundRating === undefined ? [round.rating] : [round.rating, round.roundRating])
  const domain: [number, number] = plotted.length ? [Math.floor(Math.min(...plotted, 1000) / 10) * 10 - 10, Math.ceil(Math.max(...plotted, 1000) / 10) * 10 + 10] : [900, 1100]

  return (
    <Dialog open={Boolean(player)} onClose={onClose} fullWidth maxWidth="sm" scroll="paper">
      <DialogTitle className="phTitle">
        <span>{player ? player.charAt(0).toUpperCase() + player.slice(1) : ""}</span>
        <IconButton aria-label="close" onClick={onClose}><CloseIcon /></IconButton>
      </DialogTitle>
      <DialogContent className="playerHistory">
        {history.length === 0 ? (
          <i>No rounds played this season yet.</i>
        ) : (
          <>
            <div className="phStats">
              <div className="phStat"><span>Rating</span><strong>{current}</strong></div>
              <div className="phStat"><span>Peak</span><strong>{peak}</strong></div>
              <div className="phStat"><span>Rounds</span><strong>{history.length}</strong></div>
              {leagueHasHats(league) && features.has("hats") && <div className="phStat"><span>Hats</span><strong>{hats}</strong></div>}
            </div>

            <div className="phChart">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" tick={false} />
                  <YAxis domain={domain} width={60} label={{ value: "Elo", angle: -90, position: "insideLeft" }} />
                  <Tooltip content={<HistoryTooltip />} />
                  <ReferenceLine y={1000} stroke="red" strokeDasharray="3 3" />
                  <Legend />
                  <Line type="monotone" dataKey="rating" name="Rating" stroke="dodgerBlue" dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="roundRating" name="Round rating" stroke="darkOrange" dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <h4>Round by round</h4>
            <ol className="phRounds">
              {[...history].reverse().map((round, index) => (
                <li key={index}>
                  <div className="phCourse">
                    <strong>{round.course}</strong>
                    <small>{round.date}</small>
                  </div>
                  <span className="phRating">{round.rating}</span>
                  <span className={`phChange ${round.change >= 0 ? "up" : "down"}`}>
                    {round.change >= 0 ? "+" : ""}{round.change}
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
