import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine, type TooltipProps } from 'recharts';
import { colorArray } from './colorArray'
import type { EloGraphEntry, EloMap } from '../../types'

import './rankings.scss'

const round1 = (value: number) => Math.round(value * 10) / 10

interface GraphPoint {
  index: number
  course: string
  date: string
  elo: EloMap
}

function SeasonTooltip ({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload || !payload.length) return null
  const round = payload[0].payload as GraphPoint
  const players = [...payload].filter(p => p.value !== undefined).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
  return (
    <div className="phTooltip">
      <strong>{round.course}</strong>
      <div>{round.date}</div>
      {players.map((p, index) => (
        <div key={String(p.dataKey) + index} style={{ color: p.color }}>{p.name}: {round1(p.value ?? 0)}</div>
      ))}
    </div>
  )
}

export interface HistoricalRankingsProps {
  eloGraph: Record<string, EloGraphEntry | null> | null | undefined
  playersInLeague: Array<string | undefined> | undefined
}

export default function HistoricalRankings (props: HistoricalRankingsProps) {
  // Members can contain blanks or repeats; a repeated name would draw the same line (and tooltip row) twice
  const players = Array.from(new Set((props.playersInLeague || []).filter((name): name is string => Boolean(name))))

  // One point per round: everyone's rating after that round, oldest first
  const graph: GraphPoint[] = Object.values(props.eloGraph || {})
    .filter((entry): entry is EloGraphEntry => Boolean(entry && entry.holderElo))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map((entry, index) => ({
      index,
      course: entry.course,
      date: String(entry.date).slice(0, 10),
      elo: entry.holderElo
    }))

  const ratings = graph.flatMap(round => Object.values(round.elo)).filter(Number.isFinite)
  const domain: [number, number] = ratings.length
    ? [Math.floor(Math.min(...ratings, 1000) / 10) * 10 - 10, Math.ceil(Math.max(...ratings, 1000) / 10) * 10 + 10]
    : [900, 1100]

  return (
    <div className="graph">
      <h3>Season ELO Ratings</h3>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={graph} margin={{ top: 5, right: 10, left: 0, bottom: 30 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey="index"
            tickFormatter={(index: number) => graph[index]?.date.slice(5) || ""}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis domain={domain} width={50} />
          <Tooltip content={<SeasonTooltip />} />
          <Legend verticalAlign="top" height={36} />
          <ReferenceLine y={1000} stroke="red" strokeDasharray="3 3" />
          {players.map((player, i) => (
            <Line
              type="monotone"
              dataKey={"elo." + player}
              name={player}
              stroke={colorArray[i]}
              dot={{ r: 3 }}
              key={player + "-line"}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
