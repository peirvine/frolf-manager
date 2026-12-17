import { useMemo, type ReactNode } from 'react'
import { getDoinkStats, getRoundDoinkStats } from '../../services/leagueStatsService'
import type { DoinkAverage, DoinkPlayer, PlayerCount, ScorecardMap } from '../../types'

export interface DoinkStatsProps {
  players: Record<string, DoinkPlayer>
  // This season's cards
  scorecards: ScorecardMap
}

const entryRow = (key: string | number, player: string, detail: string) => (
  <div key={key} className="doinkStatEntry"><strong>{player}</strong><small>{detail}</small></div>
)

const doinkCount = (count: number) => `${count} ${count === 1 ? "doink" : "doinks"}`

function Stat ({ label, children }: { label: string; children: ReactNode[] }) {
  return (
    <div className="doinkStat">
      <span className="doinkLabel">{label}</span>
      {children.length > 0 ? children : <small>–</small>}
    </div>
  )
}

export default function DoinkStats ({ players, scorecards }: DoinkStatsProps) {
  const totals = useMemo(() => getDoinkStats(players), [players])
  const rounds = useMemo(() => getRoundDoinkStats(scorecards), [scorecards])
  const total = (entry: PlayerCount) => entryRow(entry.player, entry.player, doinkCount(entry.count))
  const average = (entry: DoinkAverage) => entryRow(entry.player, entry.player, `${entry.average.toFixed(2)} avg`)

  return (
    <section className="doinkStats">
      <h3>Season Stats</h3>
      <div className="doinkStatGrid">
        <Stat label="Most Doinks">{(totals.mostDoinks || []).map(total)}</Stat>
        <Stat label="Fewest Doinks">{(totals.fewestDoinks || []).map(total)}</Stat>
        <Stat label="Most in a Round">
          {rounds.mostDoinksInRound.map((round, index) => entryRow(index, round.player, `${doinkCount(round.count)} at ${round.course}`))}
        </Stat>
        <Stat label="Most per Round">{rounds.mostDoinksPerRound.map(average)}</Stat>
        <Stat label="Fewest per Round">{rounds.fewestDoinksPerRound.map(average)}</Stat>
      </div>
    </section>
  )
}
