import { useMemo } from 'react'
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
import { useLeague } from '../../context/leagueContext'
import { useCurrentElo, useFeatures, useScorecards } from '../../context/leagueData'
import { isActiveMember } from '../../services/members'
import { calculateBagTags, compareRankings } from '../../services/bagTagService'
import LockedFeature from '../plans/lockedFeature'

import './rankings.scss'

// Elo and bag tag rankings side by side. A Plus feature: other leagues see a note in its place.
// `quietWhenLocked`: show nothing, rather than the note, to leagues without it (for leagues that aren't using bag tags)
export default function RankingComparison ({ quietWhenLocked = false }: { quietWhenLocked?: boolean }) {
  const features = useFeatures()
  const { members } = useLeague()
  const { current } = useScorecards()
  const { value: elo } = useCurrentElo()
  const rows = useMemo(() => {
    const names = new Set(members.filter(isActiveMember).map(member => member.uDiscDisplayName))
    const tags = calculateBagTags(current, name => names.size === 0 || names.has(name))
    return compareRankings(elo, tags)
  }, [current, members, elo])

  if (!features.has("rankingComparison")) return quietWhenLocked ? null : <LockedFeature>Comparing Elo and bag tag rankings is part of the Plus plan.</LockedFeature>

  return (
    <div className="rankingComparison">
      <h3>Elo vs Bag Tags</h3>
      <TableContainer component={Paper} variant="outlined" className="rankingsTable">
        <Table aria-label="Elo and bag tag comparison">
          <TableHead>
            <TableRow>
              <TableCell align="center">Player</TableCell>
              <TableCell align="center">Bag tag</TableCell>
              <TableCell align="center">Elo rank</TableCell>
              <TableCell align="center">Rating</TableCell>
              <TableCell align="center">Difference</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map(row => (
              <TableRow key={row.player} sx={{ '&:last-child td, &:last-child th': { border: 0 } }}>
                <TableCell align="center" className="playerCell">{row.player.charAt(0).toUpperCase() + row.player.slice(1)}</TableCell>
                <TableCell align="center">{row.tag}</TableCell>
                <TableCell align="center">{row.eloRank}</TableCell>
                <TableCell align="center">{Math.round(row.elo * 10) / 10}</TableCell>
                <TableCell align="center">
                  {row.difference === 0
                    ? <Chip icon={<UnfoldMoreIcon className="changeIcon" />} label="0" color="primary" variant="outlined" />
                    : row.difference > 0
                      ? <Chip icon={<KeyboardArrowUpIcon className="changeIcon" />} label={row.difference} color="success" variant="outlined" />
                      : <Chip icon={<KeyboardArrowDownIcon className="changeIcon" />} label={Math.abs(row.difference)} color="error" variant="outlined" />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <p>Difference is how many places a player's bag tag is above (green) or below (red) where their Elo would put them.</p>
    </div>
  )
}
