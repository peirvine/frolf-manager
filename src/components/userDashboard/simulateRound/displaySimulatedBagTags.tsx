import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import { Chip, TableCell, TableRow, TableBody, TableContainer, TableHead, Table } from '@mui/material';
import { sortedBagTags, type BagTagMap } from '../../../services/bagTagService';

// tags: everyone's tag after the simulated round; previous: the tags going into it; scores: what each player in the
// round shot
export interface SimulatedBagTags {
  tags: BagTagMap
  previous: BagTagMap
  scores: Record<string, string>
}

// Places the tag moved, up (towards tag 1) being positive
const ChangeChip = ({ from, to }: { from?: number, to: number }) => {
  if (from === undefined) return <Chip label="New" color="primary" variant="outlined" size="small" />
  const moved = from - to
  if (moved === 0) return <Chip icon={<UnfoldMoreIcon />} label="0" color="primary" variant="outlined" size="small" />
  return moved > 0
    ? <Chip icon={<KeyboardArrowUpIcon />} label={`+${moved}`} color="success" variant="outlined" size="small" />
    : <Chip icon={<KeyboardArrowDownIcon />} label={moved} color="error" variant="outlined" size="small" />
}

export default function DisplaySimulatedBagTags({ tags, previous, scores }: SimulatedBagTags) {
  return (
    <TableContainer className="simTable">
      <Table size="small" aria-label="simulated bag tags">
        <TableHead>
          <TableRow>
            <TableCell align="center">Tag</TableCell>
            <TableCell>Player</TableCell>
            <TableCell align="center">Before</TableCell>
            <TableCell align="center">Change</TableCell>
            <TableCell align="center">This round</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {sortedBagTags(tags).map(({ player, tag }) => {
            const played = scores[player] !== undefined
            return (
              <TableRow key={player} className={played ? "simPlayed" : ""}>
                <TableCell align="center">
                  <span className={`simRank simRank${tag}`}>{tag}</span>
                </TableCell>
                <TableCell className="simPlayer">{player}</TableCell>
                <TableCell align="center">{previous[player] ?? <span className="simMuted">–</span>}</TableCell>
                <TableCell align="center">{played ? <ChangeChip from={previous[player]} to={tag} /> : <span className="simMuted">–</span>}</TableCell>
                <TableCell align="center">{played ? scores[player] : <span className="simMuted">–</span>}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
