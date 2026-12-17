import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField } from '@mui/material'
import { getCurrentElo, getLeagueSettings } from '../../firebase'
import { useEffect, useState } from 'react'
import type { EloMap, LeagueInfo } from '../../types'

export default function ChooseTournamentHost(props: { league: string }) {
  const leagueID = props.league
  const [settings, setSettings] = useState<Partial<LeagueInfo>>({})
  const [elo, setElo] = useState<EloMap | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [playerToRemove, setPlayerToRemove] = useState("")

  useEffect(() => {
    async function fetchLeagueSettings() {
      try {
        const leagueSettings = await getLeagueSettings(leagueID)
        setSettings(leagueSettings === "error" ? {} : leagueSettings)
      } catch (error) {
        console.error('Error fetching league settings:', error)
      }
    }

    fetchLeagueSettings()
  }, [leagueID])

  useEffect(() => {
    async function fetchElo() {
      try {
        const currentElo = await getCurrentElo(leagueID, settings.currentSeason)
        const sortedElo = Object.entries(currentElo || {})
          .sort(([, a], [, b]) => b - a)
          .reduce<EloMap>((acc, [key, value]) => {
            acc[key] = value
            return acc
          }, {})
        setElo(sortedElo)
      } catch (error) {
        console.error('Error fetching current ELO:', error)
      }
    }

    fetchElo()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings])

  const selectHost = () => {
    if (!elo) {
      console.error('ELO data is not available.')
      return
    }
    let updatedElo = { ...elo }
    if (playerToRemove) delete updatedElo[playerToRemove]
    setChoosing(false)
    // The host selection result was only ever logged; nothing consumes it yet
  }

  return (
    <div className="leagueSettingsManager">
      <section className="manageCard">
        <h3>Choose a Tournament Host</h3>
        <h4>Current Rankings</h4>
        {elo && (
          <ol className="rankedList">
            {Object.entries(elo).map(([player]) => (
              <li key={player}>{player}</li>
            ))}
          </ol>
        )}
        <div className="manageActions" style={{ marginTop: 16 }}>
          <Button variant="contained" color="primary" onClick={() => { setPlayerToRemove(""); setChoosing(true) }}>
            Choose a Host
          </Button>
        </div>
      </section>
      <Dialog open={choosing} onClose={() => setChoosing(false)} fullWidth maxWidth="xs">
        <DialogTitle>Remove a player from the rankings</DialogTitle>
        <DialogContent>
          <TextField select fullWidth margin="dense" label="Player" value={playerToRemove} onChange={(e) => setPlayerToRemove(e.target.value)}>
            {Object.keys(elo || {}).map(player => <MenuItem key={player} value={player}>{player}</MenuItem>)}
          </TextField>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setChoosing(false)}>Cancel</Button>
          <Button variant="contained" onClick={selectHost}>OK</Button>
        </DialogActions>
      </Dialog>
    </div>
  )
}
