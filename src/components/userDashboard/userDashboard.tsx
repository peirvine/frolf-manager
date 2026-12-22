/* eslint-disable @typescript-eslint/no-unused-vars */
import react, {useEffect, useMemo, useState} from 'react'
import type React from 'react'
import { joinLeague, leaveLeague, createLeague, getPublicLeagueInfo, setFavoriteLeague } from "../../firebase"
import { Table, TableHead, TableBody, TableContainer, TableCell, TableRow, Button, Backdrop, Box, Modal, Fade, Typography, TextField, FormGroup, FormControlLabel, Checkbox, Tooltip, Alert, AlertTitle, Collapse, IconButton, Snackbar, Chip } from '@mui/material'
import { Help, Close, Star, StarBorder, SettingsOutlined, SavingsOutlined, ScienceOutlined } from '@mui/icons-material'
import { Link } from "react-router-dom";
import './userDashboard.scss'
import FunStats from './funStats';
import BillingReturn from './billingReturn';
import LeagueAvatar from '../leagueIcon/leagueIcon';
import { useLeague } from '../../context/leagueContext';
import UDiscNameDialog from '../nav/uDiscNameDialog';
import { UDISC_ALIAS_TYPES } from '../../services/uDiscNames';
import type { AlertColor, ChipProps } from '@mui/material';
import type { LeagueInfo, Result, UserRecord } from '../../types';
import useConfirm from '../confirmDialog/useConfirm'

// "Disc Golf Club" -> "DG"

const statusColor = (status: string): ChipProps["color"] => {
  if (status === "Admin") return "success"
  if (status === "Pending") return "warning"
  return "default"
}

const NO_USER_DATA: Partial<UserRecord> = {}

export default function UserDashboard () {
  const { confirm, confirmDialog } = useConfirm()
  // The person's record and the league names stay up to date on their own, so joining or leaving shows straight away
  const { user, userData: liveUserData, leagueNames: leagues } = useLeague()
  const userData = liveUserData || NO_USER_DATA
    // { leagueId: settings } for every league, read once when the list of leagues loads
  const [leagueSettings, setLeagueSettings] = useState<Record<string, Partial<LeagueInfo>>>({})
  const [open, setOpen] = useState(false)
  const [alertOpen, setAlertOpen] = useState(false)
  const [alertMessage, setAlertMessage] = useState("")
  const [alertLevel, setAlertLevel] = useState<AlertColor>("info")
  const [doink, setDoink] = useState(false)
  const [leagueName, setLeagueName] = useState("")
  const [nameDialogOpen, setNameDialogOpen] = useState(false)

  const handleOpen = () => setOpen(true)
  const handleClose = () => setOpen(false)

  const style = {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    width: 750,
    bgcolor: 'background.paper',
    border: '1px solid #000',
    boxShadow: 24,
    borderRadius: 4,
    p: 4,
  };

  useEffect(() => {
    const ids = Object.keys(leagues)
    if (ids.length === 0) return
    let cancelled = false
    Promise.all(ids.map(id => getPublicLeagueInfo(id))).then(all => {
      if (!cancelled) setLeagueSettings(Object.fromEntries(ids.map((id, i) => [id, all[i]])))
    })
    return () => { cancelled = true }
  }, [leagues])

  // { leagueId: icon id } for every league shown on the page
  const leagueIcons = useMemo(() => Object.fromEntries(Object.entries(leagueSettings).map(([id, settings]) => [id, settings?.icon || ""])), [leagueSettings])
  // The favorite league first; the rest stay in the order they were joined
  const myLeagues = useMemo(() => [...(userData.leagues || [])].sort((a, b) => Number(b.id === userData.favoriteLeague) - Number(a.id === userData.favoriteLeague)), [userData])
  // The leagues taking new players that the person isn't in yet; joining or leaving updates it on its own
  const leaguesToJoin = useMemo(() => Object.keys(leagueSettings)
    .filter(id => leagueSettings[id]?.acceptingPlayers && !(userData.leagues || []).some(x => x.id === id)), [leagueSettings, userData])

  // Joining, leaving and making leagues go through the Cloud Functions, which check who is asking and keep the league's
  // players and the person's own list of leagues in step
  const showResult = (res: Result) => {
    setAlertOpen(true)
    setAlertMessage(res.message)
    setAlertLevel(res.code)
  }

  const handleLeaveLeague = async (league: string) => showResult(await leaveLeague(league))

  const handleJoinLeague = async (league: string) => showResult(await joinLeague(league))

  const handleCreateNewLeague = async () => {
    const res = await createLeague(leagueName, doink)
    showResult(res)
    if (res.code === "success") {
      setLeagueName("")
      setDoink(false)
      setOpen(false)
    }
  }

  const toggleFavorite = async (league: string) => {
    if (user) showResult(await setFavoriteLeague(user, userData.favoriteLeague === league ? null : league))
  }

  const confirmLeaveLeague = async (league: string) => {
    if (await confirm({ title: `Leave ${leagues[league]}?`, confirmLabel: "Leave", destructive: true })) handleLeaveLeague(league)
  }

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setDoink(event.target.checked);
  };
  
  return (
    <div className="userDashboard">
      <BillingReturn />
      <h1>Hi, {user?.displayName}</h1>
      <p className="dashIntro">Manage your leagues, run what-if rounds, or start something new.</p>
      {/* <FunStats user={userData} leagues={userData.leagues} leagueNames={leagues} /> */}
      <Box sx={{ width: '100%' }}>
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
      </Box>
      <section className="dashSection">
        <h2>UDisc Names</h2>
        <div className="createCard namesCard">
          <dl className="uDiscNames">
            <dt>Normal round</dt>
            <dd>{userData.uDiscDisplayName || <i>not set</i>}</dd>
            {UDISC_ALIAS_TYPES.map(({ key, label }) => (
              <react.Fragment key={key}>
                <dt>{label.replace(" name", "")}</dt>
                <dd>{userData.uDiscAliases?.[key] || <i>same as normal</i>}</dd>
              </react.Fragment>
            ))}
          </dl>
          <Button variant="outlined" onClick={() => setNameDialogOpen(true)}>Edit</Button>
        </div>
        <UDiscNameDialog
          open={nameDialogOpen}
          user={user}
          currentName={userData.uDiscDisplayName || ""}
          currentAliases={userData.uDiscAliases || {}}
          onCancel={() => setNameDialogOpen(false)}
          onSaved={() => setNameDialogOpen(false)}
        />
      </section>
      <section className="dashSection">
        <h2>My Leagues</h2>
        {userData.leagues && userData.leagues.length > 0 ? (
          <div className="leagueGrid leagueRows">
            {myLeagues.map(x => (
              <div className={`leagueCard${x.membershipStatus === "Admin" ? " leagueCardAdmin" : ""}`} key={x.id}>
                <div className="leagueCardHeader">
                  <LeagueAvatar name={leagues[x.id]} icon={leagueIcons[x.id]} />
                  <div className="leagueCardTitle">
                    <strong>{leagues[x.id]}</strong>
                    <div className="leagueCardMeta">
                      <Chip
                        size="small"
                        label={x.membershipStatus}
                        color={statusColor(x.membershipStatus)}
                        variant={x.membershipStatus === "Member" ? "outlined" : "filled"}
                      />
                      {leagueSettings[x.id]?.currentSeason !== undefined && <span>Season {String(leagueSettings[x.id]?.currentSeason).replace(/^Season\s*/i, "")}</span>}
                      <button type="button" className="leagueLeave" onClick={() => confirmLeaveLeague(x.id)}>{x.membershipStatus === "Invited" ? "Decline" : "Leave"}</button>
                    </div>
                    {x.membershipStatus === "Pending" && (
                      <p className="leagueCardNote">Waiting for a league admin to approve your request.</p>
                    )}
                    {x.membershipStatus === "Invited" && (
                      <p className="leagueCardNote">
                        You've been invited to this league.{" "}
                        <Button size="small" variant="contained" onClick={() => handleJoinLeague(x.id)}>Accept</Button>
                      </p>
                    )}
                  </div>
                </div>
                <div className="leagueTiles">
                  {x.isAdmin && (
                    <Link className="leagueTile" to="./manageLeague" state={{ leagueId: x.id, leagueName: leagues[x.id] }}>
                      <SettingsOutlined />
                      Manage
                    </Link>
                  )}
                  {(x.membershipStatus === "Admin" || (x.isTreasurer && x.membershipStatus === "Member")) && (
                    <Link className="leagueTile" to="./treasury" state={{ leagueId: x.id, leagueName: leagues[x.id] }}>
                      <SavingsOutlined />
                      Treasury
                    </Link>
                  )}
                  {x.membershipStatus !== "Invited" && (
                    <Link className="leagueTile" to="./simulateRound" state={{ leagueId: x.id, leagueName: leagues[x.id] }}>
                      <ScienceOutlined />
                      Simulate
                    </Link>
                  )}
                </div>
                {x.membershipStatus !== "Pending" && x.membershipStatus !== "Invited" && (
                  <Tooltip title={userData.favoriteLeague === x.id ? "Your favorite league. Click to clear" : "Make this your favorite league, shown first when you visit"}>
                    <IconButton
                      className="leagueFavorite"
                      aria-label={userData.favoriteLeague === x.id ? `Clear ${leagues[x.id]} as your favorite league` : `Make ${leagues[x.id]} your favorite league`}
                      onClick={() => toggleFavorite(x.id)}
                    >
                      {userData.favoriteLeague === x.id ? <Star color="warning" /> : <StarBorder />}
                    </IconButton>
                  </Tooltip>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="emptyCard">
            <p>You're not a member of a league yet.</p>
            <p>Join one below, or create your own.</p>
          </div>
        )}
      </section>

      {leaguesToJoin && leaguesToJoin.length > 0 ? (
        <section className="dashSection">
          <h2>Leagues Available to Join</h2>
          <div className="leagueGrid">
            {leaguesToJoin.map(league => (
              <div className="leagueCard joinCard" key={league}>
                <div className="leagueCardHeader">
                  <LeagueAvatar name={leagues[league]} icon={leagueIcons[league]} />
                  <div className="leagueCardTitle">
                    <strong>{leagues[league]}</strong>
                  </div>
                </div>
                <div className="leagueCardActions">
                  <Button variant="outlined" onClick={() => handleJoinLeague(league)}>Join</Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null
      }

      <section className="dashSection">
        <div className="createCard">
          <div>
            <h2>Create a new League</h2>
            <p>Want to get in on the fun? Make your own league.</p>
          </div>
          <Button variant="contained" onClick={() => setOpen(true)}>Create League</Button>
        </div>
      </section>
      <Modal
        aria-labelledby="transition-modal-title"
        aria-describedby="transition-modal-description"
        open={open}
        onClose={handleClose}
        closeAfterTransition
        slots={{ backdrop: Backdrop }}
        slotProps={{
          backdrop: {
            timeout: 500,
          },
        }}
      >
        <Fade in={open}>
          <Box sx={style}>
            <h2>Create a new League</h2>
            <p>All leagues are subject to approval from DiscGolfManager staff</p>
            <FormGroup>
              <TextField
                required
                id="outlined-required"
                label="League Name"
                onChange={(e) => setLeagueName(e.target.value)}
                style={{ marginBottom: 15}}
              />
              <h4 style={{marginBottom: 0}}>League Extras</h4>
              <Table style={{ width: "33%" }}>
                <TableRow>
                  <TableCell>
                    <FormControlLabel control={<Checkbox checked={doink} onChange={handleChange} />} label="Doink Fund" />
                  </TableCell>
                  <TableCell>
                    <Tooltip placement="right" title="A way to track and penalize tree hits"><Help /></Tooltip>
                  </TableCell>
                </TableRow>
              </Table>
              <Button variant="contained" color="success" onClick={() => handleCreateNewLeague()}>Create League</Button>
            </FormGroup>
          </Box>
        </Fade>
      </Modal>
      {confirmDialog}
    </div>
  )
}
