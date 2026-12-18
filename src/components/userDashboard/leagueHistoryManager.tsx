import { useEffect, useState } from 'react';
import { Alert, Snackbar, Button, TextField, Dialog, DialogTitle, DialogContent, DialogActions, IconButton, Chip } from '@mui/material';
import { getSeasonEndStats } from '../../services/leagueStatsService';
import { Close, Add, EmojiEventsOutlined } from '@mui/icons-material'
import { getScorecards, setLeagueHistory, getLeagueHistory, updateLeagueHistory, deleteLeagueHistory, getLeagueMembers } from  '../../firebase'
import type { AlertColor } from '@mui/material';
import type { Award, LeagueHistoryEntry, LeagueMember, ScorecardMap, SeasonEndStats } from '../../types';
import './userDashboard.scss'
import useConfirm from '../confirmDialog/useConfirm'

type EditableAward = Required<Award>

export function LeagueHistoryManager(props: { league: string }) {
  const { confirm, notify, confirmDialog } = useConfirm()
  const [rounds, setRounds] = useState<ScorecardMap | undefined>({});
  const [tournamentRounds, setTournamentRounds] = useState<string[]>([]);
  const [stats, setStats] = useState<Partial<SeasonEndStats>>({});
  const [awards, setAwards] = useState<EditableAward[]>([])
  const [seasonNotes, setSeasonNotes] = useState("")
  const [alertOpen, setAlertOpen] = useState(false)
  const [alertMessage, setAlertMessage] = useState("")
  const [alertLevel, setAlertLevel] = useState<AlertColor>("info")
  const [history, setHistory] = useState<Record<string, LeagueHistoryEntry> | null>({})
  const [editOpen, setEditOpen] = useState(false)
  const [editSeason, setEditSeason] = useState<LeagueHistoryEntry>()
  const [DNFList, setDNFList] = useState<string[]>([])
  const [memberList, setMemberList] = useState<LeagueMember[]>([])
  const [editAwards, setEditAwards] = useState<EditableAward[]>([])
  const [editNotes, setEditNotes] = useState("")
  const [editRounds, setEditRounds] = useState<string[]>([])
  const [editDNF, setEditDNF] = useState<string[]>([])
  const [editRoundOptions, setEditRoundOptions] = useState<ScorecardMap>({})

  useEffect(() => {
    const fetchData = async () => {
      const leagueStats = await getSeasonEndStats(props.league);
      setStats(leagueStats);
      const roundRes = await getScorecards(props.league, leagueStats.season);
      setRounds(roundRes);

      const history = await getLeagueHistory(props.league);
      setHistory(history);

      // A summary already saved for the current season loads into the form
      const saved = history?.[String(leagueStats.season)]
      if (saved) {
        setAwards((saved.awards || []).map(a => ({ award: a.award || "", recipient: a.recipient || "" })))
        setSeasonNotes(saved.seasonNotes || "")
        setTournamentRounds(saved.tournamentRounds || [])
        setDNFList(saved.DNFList || [])
      }

      const members = await getLeagueMembers(props.league);
      setMemberList(Array.isArray(members) ? members : [])
    };

    fetchData();
  }, [props.league])

  const handleCloseDialog = () => {
    setEditOpen(false);
  };

  const updateAward = (index: number, field: keyof EditableAward, value: string) => {
    setAwards(awards.map((a, i) => i === index ? { ...a, [field]: value } : a))
  }

  const handleAddHistory = async () => {
    // Half-filled or empty rows aren't awards
    const awardObj: Award[] = awards.filter(a => a.award.trim() !== "" || a.recipient.trim() !== "")

    // Stats are recalculated on every save here; editing a past season leaves its snapshot alone
    const freshStats = await getSeasonEndStats(props.league)
    setStats(freshStats)

    const historyObj: LeagueHistoryEntry = {
      season: String(freshStats.season),
      stats: freshStats,
      awards: awardObj,
      tournamentRounds: tournamentRounds,
      seasonNotes: seasonNotes,
      DNFList: tournamentRounds.length > 0 ? DNFList : []
    }

    if (awardObj.length === 0) {
      const confirmAddHistory = await confirm({ title: "Continue without any awards?", confirmLabel: "Continue" });
      if (!confirmAddHistory) {
        return;
      }
    }
    setLeagueHistory(props.league, freshStats.season, historyObj).then(res => {
      if (res.code === "success") {
        setAlertOpen(true)
        setAlertLevel(res.code)
        setAlertMessage(res.message)
        refreshHistory()
      } else {
        notify("Couldn't add the season stats", "Please try again.")
      }
    })
  }

  const refreshHistory = async () => {
    setHistory(await getLeagueHistory(props.league))
  }

  const handleEdit = async (season: string) => {
    const seasonHistory = history?.[season]
    if (!seasonHistory) return
    setEditSeason(seasonHistory)
    setEditAwards((seasonHistory.awards || []).map(a => ({ award: a.award || "", recipient: a.recipient || "" })))
    setEditNotes(seasonHistory.seasonNotes || "")
    setEditRounds(seasonHistory.tournamentRounds || [])
    setEditDNF(seasonHistory.DNFList || [])
    // Tournament rounds come from that season's own scorecards, not the current season's
    const seasonRounds = await getScorecards(props.league, season)
    setEditRoundOptions(seasonRounds || {})
    setEditOpen(true)
  }

  const toggleInList = (list: string[], setList: (list: string[]) => void, item: string) => {
    setList(list.includes(item) ? list.filter(x => x !== item) : [...list, item])
  }

  const updateEditAward = (index: number, field: keyof EditableAward, value: string) => {
    setEditAwards(editAwards.map((a, i) => i === index ? { ...a, [field]: value } : a))
  }

  const handleSaveEdit = async () => {
    if (!editSeason) return
    // Stats are a snapshot taken when the season ended, so they are left alone
    const res = await updateLeagueHistory(props.league, editSeason.season, {
      awards: editAwards.filter(a => a.award.trim() !== "" || a.recipient.trim() !== ""),
      seasonNotes: editNotes,
      tournamentRounds: editRounds,
      DNFList: editRounds.length > 0 ? editDNF : []
    })
    setAlertOpen(true)
    setAlertLevel(res.code)
    setAlertMessage(res.message)
    if (res.code === "success") {
      setEditOpen(false)
      await refreshHistory()
    }
  }

  const awardRows = (list: EditableAward[], onChange: (i: number, f: keyof EditableAward, v: string) => void, onRemove: (i: number) => void) => (
    list.length === 0 ? <p className="historyEmpty">No awards yet</p> : (
      <div className="awardList">
        {list.map((award, index) => (
          <div className="awardRow" key={index}>
            <EmojiEventsOutlined className="awardIcon" />
            <TextField size="small" label="Award" value={award.award} onChange={(e) => onChange(index, "award", e.target.value)} />
            <TextField size="small" label="Recipient" value={award.recipient} onChange={(e) => onChange(index, "recipient", e.target.value)} />
            <IconButton aria-label="remove award" onClick={() => onRemove(index)}>
              <Close fontSize="small" />
            </IconButton>
          </div>
        ))}
      </div>
    )
  )

  const roundChips = (options: ScorecardMap | undefined, selected: string[], onToggle: (key: string) => void) => (
    options && Object.keys(options).length > 0 ? (
      <div className="chipRow">
        {Object.entries(options).map(([key, value]) => (
          <Chip
            key={key}
            label={`${value.Course} - ${value.Date}`}
            color={selected.includes(key) ? "primary" : "default"}
            variant={selected.includes(key) ? "filled" : "outlined"}
            onClick={() => onToggle(key)}
          />
        ))}
      </div>
    ) : <p className="historyEmpty">No rounds were played this season</p>
  )

  const dnfChips = (selected: string[], onToggle: (name: string) => void) => (
    <div className="chipRow">
      {memberList.filter(m => m.uDiscDisplayName).map((member) => {
        const name = member.uDiscDisplayName ?? ""
        return (
          <Chip
            key={name}
            label={name}
            color={selected.includes(name) ? "warning" : "default"}
            variant={selected.includes(name) ? "filled" : "outlined"}
            onClick={() => onToggle(name)}
          />
        )
      })}
    </div>
  )

  const handleDelete = async (season: string) => {
    const confirmDelete = await confirm({ title: "Delete this season's stats?", message: "This cannot be undone.", confirmLabel: "Delete", destructive: true });
    if (!confirmDelete) {
      return;
    }
    deleteLeagueHistory(props.league, season).then(res => {
      if (res.code === "success") {
        setAlertOpen(true)
        setAlertLevel(res.code)
        setAlertMessage(res.message)
        refreshHistory()
      } else {
        notify("Couldn't delete the season stats", "Please try again.")
      }
    })
  }

  const currentSeasonSaved = stats.season !== undefined && !!history?.[String(stats.season)]
  const seasons = Object.entries(history ?? {}).sort(([, x], [, y]) => Number(y.season) - Number(x.season))

  return (
    <div className="leagueHistoryManager">
      <h3>League History</h3>
      <p className="manageIntro">Wrap up a season with awards, tournament rounds and notes. The summary shows on the "About the League" page.</p>
      <section className="manageCard">
        <div className="historyHeader">
          <h3>End of season summary</h3>
          {stats.season !== undefined && <Chip className="seasonBadge" label={String(stats.season)} />}
        </div>

        <h4>Awards</h4>
        {awardRows(awards, updateAward, (i) => setAwards(awards.filter((_, j) => j !== i)))}
        <Button size="small" startIcon={<Add />} onClick={() => setAwards([...awards, { award: "", recipient: "" }])}>Add award</Button>

        <h4>Season notes</h4>
        <TextField
          fullWidth
          multiline
          rows={4}
          label="Notes (optional)"
          value={seasonNotes}
          onChange={(e) => setSeasonNotes(e.target.value)}
        />

        <h4>Tournament rounds</h4>
        <p className="historyHint">Select any rounds that were part of the tournament.</p>
        {roundChips(rounds, tournamentRounds, (key) => toggleInList(tournamentRounds, setTournamentRounds, key))}

        {tournamentRounds.length > 0 && (
          <>
            <h4>Tournament DNFs</h4>
            <p className="historyHint">Select any players who did not finish.</p>
            {dnfChips(DNFList, (name) => toggleInList(DNFList, setDNFList, name))}
          </>
        )}

        <div className="historySubmit">
          <Button variant="contained" onClick={handleAddHistory}>{currentSeasonSaved ? "Update Current Season Stats" : "Add Stats"}</Button>
        </div>
      </section>

      <section className="manageCard">
        <h3>Past seasons</h3>
        {seasons.length > 0 ? (
          <ul className="manageList seasonList">
            {seasons.map(([id, year]) => (
              <li key={id}>
                <div className="manageListMain">
                  <span className="seasonNumber">{year.season}</span>
                  <div className="seasonMeta">
                                        <div className="seasonChips">
                      <Chip size="small" variant="outlined" label={`${(year.awards || []).length} awards`} />
                      {(year.tournamentRounds || []).length > 0 && (
                        <Chip size="small" variant="outlined" label={`${year.tournamentRounds?.length} tournament rounds`} />
                      )}
                    </div>
                  </div>
                </div>
                <div className="manageActions">
                  <Button size="small" onClick={() => handleEdit(year.season)}>Edit</Button>
                  <Button size="small" color="error" onClick={() => handleDelete(year.season)}>Delete</Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="historyEmpty">No past seasons yet</p>
        )}
      </section>

      <Dialog open={editOpen} onClose={handleCloseDialog} maxWidth="md" fullWidth>
        <DialogTitle>Edit {editSeason?.season}</DialogTitle>
        <DialogContent className="historyEditDialog">
          <h4>Awards</h4>
          {awardRows(editAwards, updateEditAward, (i) => setEditAwards(editAwards.filter((_, j) => j !== i)))}
          <Button size="small" startIcon={<Add />} onClick={() => setEditAwards([...editAwards, { award: "", recipient: "" }])}>Add award</Button>

          <h4>Season notes</h4>
          <TextField
            fullWidth
            multiline
            rows={4}
            label="Season notes"
            value={editNotes}
            onChange={(e) => setEditNotes(e.target.value)}
          />

          <h4>Tournament rounds</h4>
          <p className="historyHint">Click a round to add or remove it.</p>
          {roundChips(editRoundOptions, editRounds, (key) => toggleInList(editRounds, setEditRounds, key))}

          {editRounds.length > 0 && (
            <>
              <h4>Tournament DNFs</h4>
              {dnfChips(editDNF, (name) => toggleInList(editDNF, setEditDNF, name))}
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCloseDialog}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveEdit}>Save</Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={alertOpen}>
        <Alert
          action={
            <IconButton
              aria-label="close"
              color="inherit"
              size="small"
              onClick={() => {
                setAlertOpen(false);
              }}
            >
              <Close fontSize="inherit" />
            </IconButton>
          }
          sx={{ mb: 2 }}
          severity={alertLevel}
          variant="filled"
        >
          {alertMessage}
        </Alert>
      </Snackbar>
      {confirmDialog}
    </div>
  );
}
