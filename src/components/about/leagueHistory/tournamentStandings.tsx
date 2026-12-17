import type { StoredCard } from '../../../types'
import './leagueHistory.scss'

interface Finisher {
  name: string
  total: number
  rank: number
  plusMinus: string | null
}

const ordinal = (n: number): string => {
  const suffixes: Record<number, string> = { 1: "st", 2: "nd", 3: "rd" }
  const lastTwo = n % 100
  return n + (lastTwo >= 11 && lastTwo <= 13 ? "th" : suffixes[n % 10] || "th")
}

const formatPlusMinus = (value: number): string => (value > 0 ? "+" + value : String(value))

// Podium order puts the winner in the middle: 2nd, 1st, 3rd
const podiumOrder = (finishers: Finisher[]): Finisher[] => [finishers[1], finishers[0], finishers[2]].filter(Boolean)

export default function TournamentStandings(props: { round: Array<StoredCard | null> | null | undefined; data?: string[] }) {
  const rounds = Object.values(props.round || {}).filter((round): round is StoredCard => Boolean(round && round.Players))
  if (rounds.length === 0) return <div>Loading...</div>

  const par = rounds.reduce((sum, round) => sum + (Number(round.Par) || 0), 0)
  const totals: Record<string, number> = {}
  rounds.forEach(round => {
    round.Players.forEach(player => {
      if (player.player !== "Par") {
        totals[player.player] = (totals[player.player] || 0) + (parseInt(String(player.total)) || 0)
      }
    })
  })

  const dnfs = new Set(props.data || [])
  const finishers = Object.entries(totals)
    .filter(([name]) => !dnfs.has(name))
    .map(([name, total]) => ({ name, total }))
    .sort((a, b) => a.total - b.total)
    // Tied players share a rank (1, 1, 3, ...)
    .map((player, _, all): Finisher => ({
      ...player,
      rank: 1 + all.filter(other => other.total < player.total).length,
      plusMinus: par ? formatPlusMinus(player.total - par) : null,
    }))
  const dnfPlayers = Object.keys(totals).filter(name => dnfs.has(name))

  const podium = podiumOrder(finishers.slice(0, 3))
  const rest = finishers.slice(3)

  return (
    <div className="tournamentStandings">
      <h3>Tournament Standings</h3>
      <div className="podium">
        {podium.map(player => (
          <div key={player.name} className={`place place${Math.min(player.rank, 3)}`}>
            <div className="placeInfo">
              <span className="placeName">{player.name}</span>
              <span className="placeScore">
                {player.total}{player.plusMinus && <small> ({player.plusMinus})</small>}
              </span>
            </div>
            <div className="placeBlock">{ordinal(player.rank)}</div>
          </div>
        ))}
      </div>
      {(rest.length > 0 || dnfPlayers.length > 0) && (
        <ol className="standingsList">
          {rest.map(player => (
            <li key={player.name}>
              <span className="rank">{ordinal(player.rank)}</span>
              <span className="name">{player.name}</span>
              <span className="score">
                {player.total}{player.plusMinus && <small> ({player.plusMinus})</small>}
              </span>
            </li>
          ))}
          {dnfPlayers.map(name => (
            <li key={name} className="dnf">
              <span className="rank">–</span>
              <span className="name">{name}</span>
              <span className="score">DNF</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
