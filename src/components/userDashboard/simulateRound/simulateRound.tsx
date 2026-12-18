import { useState, useEffect, useRef } from 'react';
import { Navigate, useLocation, Link } from "react-router-dom";
import { Button, TextField, LinearProgress } from '@mui/material';
import ScienceIcon from '@mui/icons-material/Science';
import ShareIcon from '@mui/icons-material/Share';
import { shareImage } from '../../../services/shareImage';
import { getLeagueMembers, getLeagueSettings, getScorecards } from '../../../firebase';
import DisplaySimulatedRankings from './displaySimulatedRankings';
import DisplaySimulatedBagTags, { type SimulatedBagTags } from './displaySimulatedBagTags';
import { isActiveMember } from '../../../services/members';
import { rankingSystemOf, replayBagTags } from '../../../services/bagTagService';
import { calculateElo } from '../../../services/eloService';
import type { ManagedLeague } from '../manageLeague';
import type { SimulatedRankings } from './displaySimulatedRankings';
import type { LeagueInfo, LeagueMember, ParsedCard } from '../../../types';
import './simulateRound.scss'

export default function SimulateRound() {
  const state = useLocation().state as ManagedLeague | null
  const [ loading, setLoading ] = useState(false)
  const [ leagueSettings, setLeagueSettings ] = useState<Partial<LeagueInfo>>({})
  const [ leagueMembers, setLeagueMembers ] = useState<LeagueMember[]>([])
  // { uDiscName: "54" }; players left blank aren't in the round
  const [ scores, setScores ] = useState<Record<string, string>>({})
  const [ par, setPar ] = useState("54")
  const [ holes, setHoles ] = useState("18")
  const [ result, setResult ] = useState<SimulatedRankings | null>(null)
  const [ bagTagResult, setBagTagResult ] = useState<SimulatedBagTags | null>(null)
  const [ error, setError ] = useState("")
  const resultsRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!state) return
    const getData = async () => {
      const [members, settings] = await Promise.all([getLeagueMembers(state.leagueId), getLeagueSettings(state.leagueId)])
      // People removed from the league aren't part of the rankings, so they aren't offered
      setLeagueMembers((Array.isArray(members) ? members : []).filter(member => member?.uDiscDisplayName && isActiveMember(member)))
      setLeagueSettings(settings === "error" ? {} : settings)
    }
    getData()
  }, [state])

  // Opened directly (e.g. a refresh) there's no league to simulate
  if (!state) return <Navigate to="/dashboard" />

  const enteredScores = Object.entries(scores).filter(([, score]) => score !== "")

  // calculateElo only looks at each player's total and how many holes there were
  const buildCard = (): ParsedCard => {
    const holeList = Array.from({ length: Number(holes) }, (_, i) => String(i + 1))
    return {
      course: "Simulated Course",
      date: "2021-10-10 0000",
      layout: "Simulated Layout",
      par,
      playerArray: [
        { player: "Par", total: par, plusMinus: "", holes: holeList },
        ...enteredScores.map(([player, total]) => ({ player, total, plusMinus: String(Number(total) - Number(par)), holes: holeList })),
      ],
    }
  }

  const handleSimulateRound = async () => {
    if (!(Number(par) > 0) || !(Number(holes) > 0)) {
      setError("Enter the course par and number of holes.")
      return
    }
    if (enteredScores.length < 2) {
      setError("Enter scores for at least two players.")
      return
    }
    setError("")
    setLoading(true)
    setResult(null)
    setBagTagResult(null)
    if (rankingSystemOf(leagueSettings.rankingSystem) === "bagTag") {
      const cards = await getScorecards(state.leagueId, leagueSettings.currentSeason)
      if (!cards) {
        setError("Couldn't read the season's rounds. Try again.")
      } else {
        // The simulated round is played last, so the tags going into it are the replay's `previous`
        const card = buildCard()
        const names = new Set(leagueMembers.map(member => member.uDiscDisplayName))
        const { tags, previous } = replayBagTags({ ...cards, simulated: { Course: card.course, Layout: card.layout, Par: card.par, Date: "2999-12-31 2359", Players: card.playerArray } }, name => names.size === 0 || names.has(name))
        setBagTagResult({ tags, previous, scores: Object.fromEntries(enteredScores) })
      }
      setLoading(false)
      return
    }
    const response = await calculateElo(buildCard(), leagueSettings.currentSeason, state.leagueId, true)
    if (response) {
      const inLeague = (player: string) => leagueMembers.some(member => member.uDiscDisplayName === player)
      setResult({ ratings: Object.fromEntries(Object.entries(response.currentElo).filter(([player]) => inLeague(player))), deltas: response.delta, roundRatings: response.prettyElo.players })
    } else {
      setError("Couldn't simulate that round. Check the scores and try again.")
    }
    setLoading(false)
  }

  const share = async () => {
    if (!resultsRef.current) return
    try {
      await shareImage(resultsRef.current, `${state.leagueName}-simulated-round.png`.replace(/\s+/g, "-"))
    } catch {
      setError("Couldn't make an image to share. Try again.")
    }
  }

  const clear = () => {
    setScores({})
    setResult(null)
    setBagTagResult(null)
    setError("")
  }

  return (
    <div className="simulateRound">
      <Link to="/dashboard" className="simBack">← Back to dashboard</Link>
      <h1>Simulate a round</h1>
      <p className="simIntro">
        See how a round would move the rankings in <strong>{state.leagueName}</strong>. Nothing is saved, and only players you enter a score for are in the round.
      </p>

      <div className="simLayout">
        <section className="pageCard simSetup">
          <h2>Round setup</h2>
          <div className="simCourse">
            <TextField label="Course par" type="number" size="small" value={par} onChange={e => setPar(e.target.value)} inputProps={{ min: 1 }} />
            <TextField label="Holes" type="number" size="small" value={holes} onChange={e => setHoles(e.target.value)} inputProps={{ min: 1 }} />
          </div>

          <h3>Scores</h3>
          {leagueMembers.length === 0 ? <i>Loading players…</i> : (
            <div className="simScores">
              {leagueMembers.map(member => (
                <TextField
                  key={member.uDiscDisplayName}
                  label={member.uDiscDisplayName}
                  type="number"
                  size="small"
                  placeholder="Not playing"
                  value={scores[member.uDiscDisplayName ?? ""] || ""}
                  onChange={e => setScores({ ...scores, [member.uDiscDisplayName ?? ""]: e.target.value })}
                  inputProps={{ min: 1 }}
                  InputLabelProps={{ shrink: true }}
                />
              ))}
            </div>
          )}

          {error && <p className="simError">{error}</p>}
          <div className="simActions">
            <Button variant="contained" startIcon={<ScienceIcon />} onClick={handleSimulateRound} disabled={loading}>Simulate Round</Button>
            <Button variant="text" onClick={clear} disabled={loading}>Clear</Button>
          </div>
        </section>

        <section className="pageCard simResults">
          <h2>Results</h2>
          {loading ? <LinearProgress /> : result || bagTagResult ? (
            <>
              {/* Only this part is shared as the picture */}
              <div ref={resultsRef} className="simShare">
                <h3>{state.leagueName}: simulated round</h3>
                {bagTagResult ? <DisplaySimulatedBagTags {...bagTagResult} /> : result && <DisplaySimulatedRankings {...result} />}
              </div>
              <Button variant="outlined" startIcon={<ShareIcon />} onClick={share}>Share results</Button>
            </>
          ) : (
            <p className="simEmpty">Enter some scores and hit <strong>Simulate Round</strong> to see where everyone would land.</p>
          )}
        </section>
      </div>
    </div>
  );
}
