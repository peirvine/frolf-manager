import { ReactNode, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Chip, MenuItem, Skeleton, TextField, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TableSortLabel } from '@mui/material'
import LeagueGate from '../../context/LeagueGate'
import { useLeague } from '../../context/leagueContext'
import { useCurrentElo, useDoinkFund, useEloDeltas, useGatedSettings, useHandicaps, useHatCounts, usePlayerEloHistory, useScorecards } from '../../context/leagueData'
import { shareImage } from '../../services/shareImage'
import { getEloTimeline } from '../../services/eloService'
import { isActiveMember } from '../../services/members'
import { replayBagTags } from '../../services/bagTagService'
import { rankingSystemOf } from '../../services/bagTagService'
import { formatHandicap, nameKey, scaledHandicap } from '../../services/handicapService'
import { buildCourseRows, buildPlayerRows, buildRoundRecords, countOffSeason, doinksByPlayer, eloRange, formatVsPar } from '../../services/statsPageService'
import { leagueHasHats, timeOf } from '../../services/statsUtils'
import LeagueStats from '../userDashboard/leagueStats'

import './stats.scss'

type SortKey = 'player' | 'rounds' | 'elo' | 'change' | 'tag' | 'handicap' | 'average' | 'best' | 'aces' | 'hats' | 'doinks' | 'attendance' | 'consistency' | 'peak'

interface PlayerLine {
  player: string
  rounds: number
  elo?: number
  change?: number
  tag?: number
  handicap?: number
  average: number | null
  best: { vsPar: number; course: string } | null
  aces: number
  hats: number
  doinks: number
  attendance: number | null
  consistency: number | null
  peak?: number
  low?: number
}

const formatDate = (date: string) => {
  const time = timeOf(date)
  return time ? new Date(time).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : date
}

const round1 = (value: number) => Math.round(value * 10) / 10

function Tile ({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="statsTile">
      <span className="statsTileLabel">{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </div>
  )
}

function ShareButton ({ target, fileName, label }: { target: React.RefObject<HTMLElement>; fileName: string; label: string }) {
  const [busy, setBusy] = useState(false)
  const share = async () => {
    if (!target.current || busy) return
    setBusy(true)
    try {
      await shareImage(target.current, fileName)
    } catch (error) {
      console.error('Could not share stats', error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button className="statsShare" variant="contained" disabled={busy} onClick={share} data-no-capture>{label}</Button>
  )
}

// A card on the page that can be shared as a picture on its own
function Section ({ title, fileName, className = '', children }: { title: string; fileName: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  return (
    <section className={`statsCard ${className}`} ref={ref}>
      <h3>{title}</h3>
      {children}
      <ShareButton target={ref} fileName={fileName} label={`Share ${title}`} />
    </section>
  )
}

// Every stat the site keeps for the league, in one place. Anyone in the league can see it.
export default function Stats () {
  const { leagueId, members: leagueMembers, season } = useLeague()
  const settings = useGatedSettings()
  const bagTags = rankingSystemOf(settings?.rankingSystem) === 'bagTag'
  const { current: cards, loaded } = useScorecards()
  const { value: elo } = useCurrentElo()
  const { value: deltas } = useEloDeltas()
  const handicaps = useHandicaps()
  const { value: hatCounts } = useHatCounts()
  const { value: eloHistory } = usePlayerEloHistory()
  const doinkFund = useDoinkFund()
  const hasHats = leagueHasHats(leagueId) && Boolean(hatCounts)
  const hasDoinks = Boolean(settings?.doinkFund)

  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: bagTags ? 'tag' : 'elo', descending: !bagTags })

  // People removed from the league drop out of the stats
  const memberNames = useMemo(
    () => leagueMembers.filter(isActiveMember).map(member => member.uDiscDisplayName).filter((name): name is string => Boolean(name)),
    [leagueMembers]
  )
  const playerRows = useMemo(() => buildPlayerRows(cards, memberNames.length ? memberNames : undefined), [cards, memberNames])
  const courseRows = useMemo(() => buildCourseRows(cards), [cards])
  const records = useMemo(() => buildRoundRecords(cards), [cards])
  const doinkHotSpot = useMemo(() => courseRows.filter(course => course.doinks > 0).sort((a, b) => b.doinks - a.doinks)[0], [courseRows])
  const tags = useMemo(() => {
    if (!bagTags) return {}
    const names = new Set(memberNames)
    return replayBagTags(cards, name => names.size === 0 || names.has(name)).tags
  }, [bagTags, cards, memberNames])

  const lines = useMemo((): PlayerLine[] => {
    const handicapOf = (name: string) => {
      const entry = Object.entries(handicaps?.current || {}).find(([player]) => nameKey(player) === nameKey(name))?.[1]
      return entry ? scaledHandicap(entry, 18) : undefined
    }
    const lookup = <T,>(record: Record<string, T> | null | undefined, name: string): T | undefined =>
      record?.[name] ?? Object.entries(record || {}).find(([key]) => nameKey(key) === nameKey(name))?.[1]
    const doinkTotals = doinksByPlayer(doinkFund.players, leagueMembers)
    const doinkOf = (name: string) => doinkTotals[nameKey(name)] || 0

    return playerRows.map(row => ({
      player: row.player,
      rounds: row.rounds,
      elo: lookup(elo, row.player),
      change: lookup(deltas, row.player),
      tag: lookup(tags, row.player),
      handicap: handicapOf(row.player),
      average: row.averageVsPar,
      best: row.best,
      aces: row.aces,
      hats: lookup(hatCounts, row.player) || 0,
      doinks: doinkOf(row.player),
      attendance: row.attendance,
      consistency: row.consistency,
      ...(() => {
        const range = eloRange(getEloTimeline(lookup(eloHistory, row.player) || []))
        return { peak: range?.peak, low: range?.low }
      })(),
    }))
  }, [playerRows, elo, deltas, tags, handicaps, hatCounts, doinkFund.players, leagueMembers, eloHistory])

  const sorted = useMemo(() => {
    const value = (line: PlayerLine): number | string | null => {
      switch (sort.key) {
        case 'player': return line.player.toLowerCase()
        case 'rounds': return line.rounds
        case 'elo': return line.elo ?? null
        case 'change': return line.change ?? null
        case 'tag': return line.tag ?? null
        case 'handicap': return line.handicap ?? null
        case 'average': return line.average
        case 'best': return line.best?.vsPar ?? null
        case 'aces': return line.aces
        case 'hats': return line.hats
        case 'doinks': return line.doinks
        case 'attendance': return line.attendance
        case 'consistency': return line.consistency
        case 'peak': return line.peak ?? null
      }
    }
    return [...lines].sort((a, b) => {
      const x = value(a)
      const y = value(b)
      // Players without a value always sit at the bottom
      if (x === null && y === null) return 0
      if (x === null) return 1
      if (y === null) return -1
      const order = x < y ? -1 : x > y ? 1 : 0
      return sort.descending ? -order : order
    })
  }, [lines, sort])

  const sortBy = (key: SortKey) => setSort(previous => ({ key, descending: previous.key === key ? !previous.descending : !['player', 'tag', 'average', 'best', 'handicap', 'consistency'].includes(key) }))
  const Header = ({ id, label, numeric = true }: { id: SortKey; label: string; numeric?: boolean }) => (
    <TableCell align={numeric ? 'center' : 'left'} sortDirection={sort.key === id ? (sort.descending ? 'desc' : 'asc') : false}>
      <TableSortLabel active={sort.key === id} direction={sort.key === id && !sort.descending ? 'asc' : 'desc'} onClick={() => sortBy(id)}>{label}</TableSortLabel>
    </TableCell>
  )

  const sortOptions: Array<{ id: SortKey; label: string }> = [
    { id: 'player', label: 'Player' },
    { id: 'rounds', label: 'Rounds' },
    ...(bagTags ? [{ id: 'tag' as SortKey, label: 'Tag' }] : [{ id: 'elo' as SortKey, label: 'Elo' }, ...(deltas ? [{ id: 'change' as SortKey, label: 'Change' }] : [])]),
    ...(handicaps ? [{ id: 'handicap' as SortKey, label: 'Handicap' }] : []),
    { id: 'average', label: 'Avg vs par' },
    { id: 'best', label: 'Best round' },
    { id: 'attendance', label: 'Attendance' },
    { id: 'consistency', label: 'Consistency' },
    ...(bagTags ? [] : [{ id: 'peak' as SortKey, label: 'Elo range' }]),
    { id: 'aces', label: 'Aces' },
    ...(hasHats ? [{ id: 'hats' as SortKey, label: 'Hats' }] : []),
    ...(hasDoinks ? [{ id: 'doinks' as SortKey, label: 'Doinks' }] : []),
  ]

  const pageRef = useRef<HTMLDivElement>(null)
  const roundsPlayed = Object.keys(cards).length
  const offSeason = countOffSeason(cards)
  const bestRound = useMemo(() => lines.flatMap(line => line.best ? [{ player: line.player, ...line.best }] : []).sort((a, b) => a.vsPar - b.vsPar)[0], [lines])

  return (
    <div className="statsPage" ref={pageRef}>
      <h1>League Stats</h1>
      <LeagueGate>
        <p className="statsIntro">Everything the site tracks for your league{season !== undefined ? ` in ${season}` : ""}, in one place.</p>

        <Section title="Season at a glance" fileName="league-stats-glance.png">
          {loaded ? (
            <div className="statsTiles">
              <Tile label="Rounds" value={roundsPlayed} hint={offSeason > 0 ? `${offSeason} off-season` : undefined} />
              <Tile label="Players" value={playerRows.length} hint="with a round" />
              <Tile label="Courses" value={courseRows.length} />
              <Tile label="Aces" value={playerRows.reduce((sum, row) => sum + row.aces, 0)} />
              {bestRound && <Tile label="Best round" value={formatVsPar(bestRound.vsPar)} hint={`${bestRound.player} at ${bestRound.course}`} />}
              {hasDoinks && doinkHotSpot && <Tile label="Doink hot spot" value={doinkHotSpot.course} hint={`${doinkHotSpot.doinks} ${doinkHotSpot.doinks === 1 ? 'doink' : 'doinks'} in ${doinkHotSpot.doinkRounds} ${doinkHotSpot.doinkRounds === 1 ? 'round' : 'rounds'}`} />}
              {hasDoinks && <Tile label="Doinks" value={Object.values(doinkFund.players).reduce((sum, player) => sum + (Number(player.doinks) || 0), 0)} hint="this season" />}
            </div>
          ) : (
            <div className="statsTiles">{[0, 1, 2, 3].map(i => <Skeleton key={i} variant="rounded" height={70} />)}</div>
          )}
        </Section>

        <Section title="Players" fileName="league-stats-players.png">
          {!loaded ? <Skeleton variant="rounded" height={160} /> : sorted.length === 0 ? <i>No one has played a round this season yet.</i> : (
            <>
            <TextField
              select
              size="small"
              label="Sort by"
              className="statsSortSelect"
              value={sort.key}
              onChange={(e) => sortBy(e.target.value as SortKey)}
              helperText="Choose it again to reverse the order"
            >
              {sortOptions.map(option => <MenuItem key={option.id} value={option.id}>{option.label}</MenuItem>)}
            </TextField>
            <TableContainer className="statsTable statsPlayers">
              <Table size="small" aria-label="player stats">
                <TableHead>
                  <TableRow>
                    <Header id="player" label="Player" numeric={false} />
                    <Header id="rounds" label="Rounds" />
                    {!bagTags && <Header id="elo" label="Elo" />}
                    {!bagTags && deltas && <Header id="change" label="Change" />}
                    {bagTags && <Header id="tag" label="Tag" />}
                    {handicaps && <Header id="handicap" label="Handicap" />}
                    <Header id="average" label="Avg vs par" />
                    <Header id="best" label="Best round" />
                    <Header id="attendance" label="Attendance" />
                    <Header id="consistency" label="Consistency" />
                    {!bagTags && <Header id="peak" label="Elo range" />}
                    <Header id="aces" label="Aces" />
                    {hasHats && <Header id="hats" label="Hats" />}
                    {hasDoinks && <Header id="doinks" label="Doinks" />}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {sorted.map(line => (
                    <TableRow key={line.player} hover>
                      <TableCell className="statsPlayer">{line.player}</TableCell>
                      <TableCell align="center" data-label="Rounds">{line.rounds}</TableCell>
                      {!bagTags && <TableCell align="center" data-label="Elo">{line.elo !== undefined ? round1(line.elo) : '–'}</TableCell>}
                      {!bagTags && deltas && (
                        <TableCell align="center" data-label="Change">
                          {line.change === undefined ? '–' : <Chip size="small" variant="outlined" color={line.change > 1 ? 'success' : line.change < -1 ? 'error' : 'default'} label={`${line.change > 0 ? '+' : ''}${round1(line.change)}`} />}
                        </TableCell>
                      )}
                      {bagTags && <TableCell align="center" data-label="Tag">{line.tag ?? '–'}</TableCell>}
                      {handicaps && <TableCell align="center" data-label="Handicap">{line.handicap !== undefined ? formatHandicap(line.handicap) : '–'}</TableCell>}
                      <TableCell align="center" data-label="Avg vs par">{line.average !== null ? formatVsPar(line.average) : '–'}</TableCell>
                      <TableCell align="center" data-label="Best round">{line.best ? <span title={line.best.course}>{formatVsPar(line.best.vsPar)} <small className="bestCourse">{line.best.course}</small></span> : '–'}</TableCell>
                      <TableCell align="center" data-label="Attendance">{line.attendance !== null ? `${Math.round(line.attendance * 100)}%` : '–'}</TableCell>
                      <TableCell align="center" data-label="Consistency">{line.consistency !== null ? `±${round1(line.consistency)}` : '–'}</TableCell>
                      {!bagTags && <TableCell align="center" data-label="Elo range">{line.peak !== undefined && line.low !== undefined ? `${Math.round(line.low)}–${Math.round(line.peak)}` : '–'}</TableCell>}
                      <TableCell align="center" data-label="Aces">{line.aces || '–'}</TableCell>
                      {hasHats && <TableCell align="center" data-label="Hats">{line.hats || '–'}</TableCell>}
                      {hasDoinks && <TableCell align="center" data-label="Doinks">{line.doinks || '–'}</TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            </>
          )}
        </Section>

        {loaded && (records.lowest || records.biggestMargin) && (
          <Section title="Round records" fileName="league-stats-records.png">
            <div className="statsTiles recordTiles">
              {records.lowest && <Tile label="Lowest round" value={formatVsPar(records.lowest.value)} hint={`${records.lowest.player} at ${records.lowest.course}, ${formatDate(records.lowest.date)}`} />}
              {records.highest && <Tile label="Highest round" value={formatVsPar(records.highest.value)} hint={`${records.highest.player} at ${records.highest.course}, ${formatDate(records.highest.date)}`} />}
              {records.biggestMargin && <Tile label="Biggest win" value={`${records.biggestMargin.value} ${records.biggestMargin.value === 1 ? 'stroke' : 'strokes'}`} hint={`${records.biggestMargin.player} at ${records.biggestMargin.course}, ${formatDate(records.biggestMargin.date)}`} />}
              {records.largestField && <Tile label="Biggest card" value={`${records.largestField.value} players`} hint={`${records.largestField.course}, ${formatDate(records.largestField.date)}`} />}
            </div>
          </Section>
        )}

        <Section title="Courses" fileName="league-stats-courses.png">
          {!loaded ? <Skeleton variant="rounded" height={120} /> : courseRows.length === 0 ? <i>No rounds have been played this season yet.</i> : (
            <TableContainer className="statsTable statsCourses">
              <Table size="small" aria-label="course stats">
                <TableHead>
                  <TableRow>
                    <TableCell>Course</TableCell>
                    <TableCell align="center">Rounds</TableCell>
                    <TableCell align="center">Players</TableCell>
                    <TableCell align="center">Strokes / hole</TableCell>
                    <TableCell align="center">Best round</TableCell>
                    {hasDoinks && <TableCell align="center">Doinks</TableCell>}
                    <TableCell align="center">Last played</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {courseRows.map(course => (
                    <TableRow key={course.course} hover>
                      <TableCell className="statsPlayer">{course.course}</TableCell>
                      <TableCell align="center" data-label="Rounds">{course.rounds}</TableCell>
                      <TableCell align="center" data-label="Players">{course.players}</TableCell>
                      <TableCell align="center" data-label="Strokes / hole">{course.strokesPerHole !== null ? course.strokesPerHole.toFixed(2) : '–'}</TableCell>
                      <TableCell align="center" data-label="Best round">{course.best ? <div className="statsStack"><span>{formatVsPar(course.best.vsPar)}</span><small>{course.best.player}</small></div> : '–'}</TableCell>
                      {hasDoinks && (
                        <TableCell align="center" data-label="Doinks">
                          {course.doinkRounds > 0 ? <div className="statsStack"><span>{course.doinks}</span><small>{(course.doinks / course.doinkRounds).toFixed(1)} per round</small></div> : '–'}
                        </TableCell>
                      )}
                      <TableCell align="center" data-label="Last played">{course.lastPlayed ? formatDate(course.lastPlayed) : '–'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Section>

        <section className="statsCard statsHighlights">
          {leagueId && <LeagueStats league={leagueId} eloStats={!bagTags} />}
        </section>

        <section className="statsCard statsLinks">
          <h3>More detail</h3>
          <ul>
            <li><Link to="/rankings">{bagTags ? 'Bag tag standings and history' : 'Rankings, handicaps and Elo history'}</Link></li>
            {!bagTags && <li><Link to="/rankings/detailedRankings">How each round's Elo was calculated</Link></li>}
            <li><Link to="/scorecards">Every scorecard</Link></li>
            <li><Link to="/aboutLeague">Past seasons and awards</Link></li>
            {hasDoinks && <li><Link to="/doink">Doink fund</Link></li>}
          </ul>
        </section>

        <ShareButton target={pageRef} fileName="league-stats.png" label="Share All Stats" />
      </LeagueGate>
    </div>
  )
}
