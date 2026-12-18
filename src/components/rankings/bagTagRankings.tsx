import { useMemo, useState } from 'react'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Paper from '@mui/material/Paper'
import Chip from '@mui/material/Chip'
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp'
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown'
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore'
import { Dialog, DialogTitle, DialogContent, IconButton } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, type TooltipProps } from 'recharts'
import { useLeague } from '../../context/leagueContext'
import { useScorecards } from '../../context/leagueData'
import { isActiveMember } from '../../services/members'
import { replayBagTags, sortedBagTags, type BagTagRound } from '../../services/bagTagService'

import './rankings.scss'

const capitalize = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

// Positive means the player moved up (towards tag 1)
const ChangeChip = ({ from, to }: { from?: number, to: number }) => {
  if (from === undefined) return <Chip label="New" color="primary" variant="outlined" />
  const moved = from - to
  if (moved === 0) return <Chip icon={<UnfoldMoreIcon className="changeIcon" />} label="0" color="primary" variant="outlined" />
  return moved > 0
    ? <Chip icon={<KeyboardArrowUpIcon className="changeIcon" />} label={moved} color="success" variant="outlined" />
    : <Chip icon={<KeyboardArrowDownIcon className="changeIcon" />} label={Math.abs(moved)} color="error" variant="outlined" />
}

function HistoryTooltip ({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload || !payload.length) return null
  const round = payload[0].payload as BagTagRound
  return (
    <div className="phTooltip">
      <strong>{round.course}</strong>
      <div>{round.date}</div>
      <div>Tag {round.tag}</div>
    </div>
  )
}

function BagTagHistory ({ player, rounds, onClose }: { player: string | null, rounds: BagTagRound[], onClose: () => void }) {
  const best = rounds.length ? Math.min(...rounds.map(round => round.tag)) : null
  return (
    <Dialog open={Boolean(player)} onClose={onClose} fullWidth maxWidth="sm" scroll="paper">
      <DialogTitle className="phTitle">
        <span>{player ? capitalize(player) : ""}</span>
        <IconButton aria-label="close" onClick={onClose}><CloseIcon /></IconButton>
      </DialogTitle>
      <DialogContent className="playerHistory">
        {rounds.length === 0 ? (
          <i>No rounds played this season yet.</i>
        ) : (
          <>
            <div className="phStats">
              <div className="phStat"><span>Tag</span><strong>{rounds[rounds.length - 1].tag}</strong></div>
              <div className="phStat"><span>Best</span><strong>{best}</strong></div>
              <div className="phStat"><span>Rounds</span><strong>{rounds.length}</strong></div>
            </div>
            <div className="phChart">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={rounds} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" tick={false} />
                  {/* Tag 1 is the best, so it's drawn at the top */}
                  <YAxis reversed allowDecimals={false} domain={[1, 'dataMax']} width={60} label={{ value: "Tag", angle: -90, position: "insideLeft" }} />
                  <Tooltip content={<HistoryTooltip />} />
                  <Line type="monotone" dataKey="tag" name="Tag" stroke="dodgerBlue" dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <h4>Round by round</h4>
            <ol className="phRounds">
              {[...rounds].reverse().map((round, index) => {
                const moved = round.from === undefined ? 0 : round.from - round.tag
                return (
                  <li key={index}>
                    <div className="phCourse">
                      <strong>{round.course}</strong>
                      <small>{round.date}</small>
                    </div>
                    <span className="phRating">{round.tag}</span>
                    <span className={`phChange ${moved >= 0 ? "up" : "down"}`}>
                      {round.from === undefined ? "New" : `${moved >= 0 ? "+" : ""}${moved}`}
                    </span>
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

// The current season's bag tags, worked out from its saved rounds
export default function BagTagRankings () {
  const { members } = useLeague()
  const { current } = useScorecards()
  const [selected, setSelected] = useState<string | null>(null)
  const replay = useMemo(() => {
    const names = new Set(members.filter(isActiveMember).map(member => member.uDiscDisplayName))
    // Until the member list has loaded, everyone on a card is counted
    return replayBagTags(current, name => names.size === 0 || names.has(name))
  }, [current, members])
  const tags = useMemo(() => sortedBagTags(replay.tags), [replay])

  return (
    <>
      <BagTagHistory player={selected} rounds={(selected && replay.history[selected]) || []} onClose={() => setSelected(null)} />
      <TableContainer component={Paper} variant="outlined" className="rankingsTable">
        <Table aria-label="Bag tag rankings">
          <TableHead>
            <TableRow>
              <TableCell align="center">Tag</TableCell>
              <TableCell align="center">Player</TableCell>
              <TableCell align="center">Previous</TableCell>
              <TableCell align="center">Change</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {tags.map(({ player, tag }) => (
              <TableRow
                key={player}
                className="clickable"
                hover
                tabIndex={0}
                role="button"
                aria-label={`Show tag history for ${player}`}
                sx={{ '&:last-child td, &:last-child th': { border: 0 } }}
                onClick={() => setSelected(player)}
                onKeyDown={(e) => { if (e.key === 'Enter') setSelected(player) }}
              >
                <TableCell align="center" className="rankCell">
                  <span className={`rankBadge rank${Math.min(tag, 4)}`}>{tag}</span>
                </TableCell>
                <TableCell align="center" className="playerCell">{capitalize(player)}</TableCell>
                <TableCell align="center">{replay.previous[player] ?? "-"}</TableCell>
                <TableCell align="center"><ChangeChip from={replay.previous[player]} to={tag} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <h3>About Bag Tags</h3>
      <p>Every player holds a numbered tag, and tag 1 is the best. After each round, the players on the card put their tags together and hand them back out by finishing order, so the winner takes the lowest number of the group. New players start with the next free number. Previous is the tag each player held before the latest round. Tap a player to see their tag history.</p>
    </>
  )
}
