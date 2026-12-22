// eslint-disable-next-line @typescript-eslint/no-unused-vars
import {useState, useEffect} from 'react'
import { getLeagueMembers, listUsers, setMemberStatus, addMemberByEmail, updateMember, syncLeagueNames } from '../../firebase'
import { Switch, FormControlLabel, Skeleton, Button, Chip, Snackbar, Alert, Dialog, DialogActions, DialogTitle, DialogContent, DialogContentText, TextField, Avatar, IconButton, Menu, MenuItem, Tooltip, Autocomplete, LinearProgress, Accordion, AccordionSummary, AccordionDetails } from '@mui/material'
import MoreVertIcon from '@mui/icons-material/MoreVert'
import EditIcon from '@mui/icons-material/EditOutlined'
import PersonRemoveIcon from '@mui/icons-material/PersonRemoveOutlined'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { UDISC_ALIAS_TYPES } from '../../services/uDiscNames'
import type { MemberAction } from '../../firebase'
import type { ChipProps } from '@mui/material'
import type { LeagueMember, ListedUser, Result, UDiscAliases } from '../../types'

// A row on the page: a league member, or someone on the site who could be added (no membership yet)
type Player = Partial<LeagueMember> & Partial<Pick<ListedUser, "uid" | "email">>

// Set when an admin removes someone without banning them
const REMOVED_STATUS = "Removed, you may reapply"
// Saved with this spelling, so existing leagues have it
const DENIED_STATUS = "Memership Denied"
const BANNED_STATUS = "Banned from the League"
const INVITED_STATUS = "Invited"

// Said after an action works, so it is clear something happened
const DONE: Record<MemberAction, string> = {
  approve: "approved", promote: "is now an admin", demote: "is no longer an admin", makeTreasurer: "is now the treasurer",
  removeTreasurer: "is no longer the treasurer", readd: "added back", deny: "denied", kick: "removed from the league",
  ban: "banned", unban: "ban lifted", add: "added to the league", uninvite: "invitation cancelled",
}

export default function LeaguePlayersManager(props: { league: string }) {
  const { league } = props
  const [ members, setMembers ] = useState<LeagueMember[]>([])
  const [ usersNotInLeague, setUsersNotInLeague ] = useState<ListedUser[]>([])
  const [ addEmail, setAddEmail ] = useState('')
  // { uid: email }; members' emails are on their accounts, not in the league's list
  const [ emails, setEmails ] = useState<Record<string, string>>({})
  const [ dialogOpen, setDialogOpen ] = useState(false)
  const [ kickedMember, setKickedMember ] = useState<Player>({})
  const [ editedMember, setEditedMember ] = useState<LeagueMember | null>(null)
  const [ uDiscName, setUDiscName ] = useState('')
  // { league, event }: the other names UDisc exports for the member being edited
  const [ uDiscAliases, setUDiscAliases ] = useState<UDiscAliases>({})
  const [ editError, setEditError ] = useState('')
  const [ notice, setNotice ] = useState<Result | null>(null)
  const [ editAdmin, setEditAdmin ] = useState(false)
  const [ editTreasurer, setEditTreasurer ] = useState(false)
  const [ saving, setSaving ] = useState(false)
  const [ search, setSearch ] = useState('')
  const [ addUid, setAddUid ] = useState<string | null>(null)
  const [ pageMenu, setPageMenu ] = useState<HTMLElement | null>(null)


  // The members and the accounts this person may see, read again after every change so the page shows what the database has
  const load = () => Promise.all([getLeagueMembers(league), listUsers(league)])
    .then(([leagueMembers, usersRes]) => {
      const users = (usersRes.code === "success" && usersRes.data) || []
      setMembers(Array.isArray(leagueMembers) ? leagueMembers : [])
      setEmails(Object.fromEntries(users.filter(user => user?.uid && user.email).map(user => [user.uid, user.email ?? ""])))
      setUsersNotInLeague(users.filter(user => !(Array.isArray(leagueMembers) ? leagueMembers : []).some(member => member.id === user.uid)))
    })
    .catch(() => {
      setMembers([])
      setUsersNotInLeague([])
    })

  useEffect(() => { load() }, [league]) // eslint-disable-line react-hooks/exhaustive-deps

  // Every change goes through a Cloud Function, which checks the caller is a league admin and keeps the league's list,
  // the person's own account and the database rules' view of who is in the league in step
  const changeMember = async (player: Player, action: MemberAction, failure: string, send = () => setMemberStatus(league, player.id ?? player.uid ?? "", action)) => {
    setSaving(true)
    try {
      const res = await send()
      setNotice(res.code === "error"
        ? { code: "error", message: `${failure} ${res.message}` }
        : { code: "success", message: `${player.name}: ${DONE[action]}` })
      await load()
      return res
    } catch (error) {
      console.error("[setMemberStatus] failed", action, error)
      setNotice({ code: "error", message: `${failure} Something went wrong. Try again.` })
    } finally {
      setSaving(false)
    }
  }

  const handlePlayer = (player: Player, action: MemberAction) => changeMember(player, action, `${player.name}'s membership couldn't be saved.`)

  const handleKickPlayer = (player: Player) => {
    setKickedMember(player)
    setDialogOpen(true)
  }

  const kickPlayer = async (player: Player, isPerma: boolean) => {
    await changeMember(player, isPerma ? "ban" : "kick", `${player.name} couldn't be removed.`)
    setDialogOpen(false)

    //todo also delete elo data
  }

  // Names players saved before the lists stayed in step with their accounts
  const handleSyncNames = async () => {
    const res = await syncLeagueNames(league)
    const changed = res.data?.changed ?? 0
    setNotice(res.code === "success"
      ? { code: "success", message: changed === 0 ? "UDisc names are already up to date" : `Updated ${changed} UDisc ${changed === 1 ? "name" : "names"}` }
      : res)
    if (res.code === "success") await load()
  }

  const handleEditPlayer = (player: Player) => {
    if (!player.id) return
    setEditedMember({ ...player, id: player.id })
    setUDiscName(player.uDiscDisplayName || '')
    setUDiscAliases(player.uDiscAliases || {})
    setEditAdmin(player.membershipStatus === 'Admin')
    setEditTreasurer(Boolean(player.isTreasurer))
    setEditError('')
  }

  // Saves to this member's entry in the league's player list, which is where their UDisc names are matched against cards
  const saveUDiscName = async () => {
    if (!editedMember) return
    const name = uDiscName.trim()
    const aliases = Object.fromEntries(UDISC_ALIAS_TYPES.map(({ key }) => [key, (uDiscAliases[key] || '').trim()]))
    // The UDisc names are only saved once there is a display name; roles can be changed without one
    if (name !== '') {
      const res = await updateMember(league, editedMember.id, name, aliases)
      if (res.code === "error") {
        setEditError(res.message)
        return
      }
    }
    // Roles go through the same function as every other membership change
    const wasAdmin = editedMember.membershipStatus === "Admin"
    const roleChanges: MemberAction[] = []
    if (editAdmin !== wasAdmin) roleChanges.push(editAdmin ? "promote" : "demote")
    if (editTreasurer !== Boolean(editedMember.isTreasurer)) roleChanges.push(editTreasurer ? "makeTreasurer" : "removeTreasurer")
    setEditedMember(null)
    for (const action of roleChanges) {
      const result = await changeMember(editedMember, action, `${editedMember.name}'s role couldn't be changed.`)
      if (result?.code === "error") return
    }
    if (roleChanges.length === 0) await load()
  }

  // Picked from the list (site admins only), they become a member straight away
  const handleAddPlayer = async (player: Player) => {
    setUsersNotInLeague(previous => previous.filter(user => user.uid !== player.uid))
    await changeMember(player, "add", `${player.name} couldn't be saved to the league.`)
  }

  const handleAddByEmail = async () => {
    const email = addEmail.trim()
    if (!email) return
    const res = await changeMember({ name: email }, "add", `${email} couldn't be invited.`, () => addMemberByEmail(league, email))
    if (res?.code === "success") {
      setNotice({ code: "success", message: `${email}: invited. They join once they accept on their dashboard.` })
      setAddEmail('')
    }
  }

  const statusColor = (status: string | undefined): ChipProps['color'] => {
    if (status === 'Admin') return 'success'
    if (status === 'Pending') return 'warning'
    if (status && status.includes('Banned')) return 'error'
    return 'default'
  }

  // Someone who is out of the league has one way back
  const comeBackAction = (player: Player): { label: string, action: MemberAction } | null => {
    if (player.membershipStatus === REMOVED_STATUS) return { label: "Add back", action: "readd" }
    if (player.membershipStatus === DENIED_STATUS) return { label: "Approve", action: "approve" }
    if (player.membershipStatus === BANNED_STATUS) return { label: "Lift ban", action: "unban" }
    return null
  }

  const pendingMembers = members.filter(player => player.membershipStatus === "Pending")
  const pastMembers = members.filter(player => [REMOVED_STATUS, DENIED_STATUS, BANNED_STATUS].includes(player.membershipStatus ?? ""))
  const leaguePlayers = members.filter(player => player.membershipStatus === "Member" || player.membershipStatus === "Admin")
  const invitedMembers = members.filter(player => player.membershipStatus === INVITED_STATUS)

  const query = search.trim().toLowerCase()
  const matchesSearch = (player: LeagueMember) => query === "" || [
    player.name, player.uDiscDisplayName, emails[player.id], ...Object.values(player.uDiscAliases ?? {}),
  ].some(text => text?.toLowerCase().includes(query))
  // Admins first, then treasurers, then everyone else; by name within each
  const rank = (player: LeagueMember) => (player.membershipStatus === "Admin" ? 0 : player.isTreasurer ? 1 : 2)
  const shownPlayers = leaguePlayers.filter(matchesSearch).sort((a, b) => rank(a) - rank(b) || (a.name ?? "").localeCompare(b.name ?? ""))

  const initials = (name: string | undefined) => (name ?? "?").split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase()

  // The roles a person can hold. Ones they have show as pills; the rest only appear when the row is hovered or focused
  const roles = (player: LeagueMember): { label: string, on: boolean, color: ChipProps["color"], set: MemberAction, off: MemberAction }[] => [
    { label: "Admin", on: player.membershipStatus === "Admin", color: "success", set: "promote", off: "demote" },
    { label: "Treasurer", on: Boolean(player.isTreasurer), color: "info", set: "makeTreasurer", off: "removeTreasurer" },
  ]

  // A steady color per person, so the list is easier to scan
  const tone = (name: string | undefined) => (name ?? "").split("").reduce((sum, char) => sum + char.charCodeAt(0), 0) % 4

  const playerNames = (player: LeagueMember) => {
    const details = [
      player.uDiscDisplayName ? `UDisc: ${player.uDiscDisplayName}` : "UDisc name not set",
      ...UDISC_ALIAS_TYPES.filter(({ key }) => player.uDiscAliases?.[key]).map(({ key, label }) => `${label.replace(" name", "")}: ${player.uDiscAliases?.[key]}`),
      emails[player.id],
    ].filter(Boolean)
    return (
      <div className="playerNames">
        <strong>{player.name}</strong>
        <small>{details.join(" · ")}</small>
      </div>
    )
  }

  const toAdd = usersNotInLeague.find(user => user.uid === addUid) ?? null

  return (
    <div className="playerManager">
      <Snackbar open={Boolean(notice)} autoHideDuration={6000} onClose={() => setNotice(null)}>
        {notice ? <Alert severity={notice.code} onClose={() => setNotice(null)}>{notice.message}</Alert> : undefined}
      </Snackbar>
      {saving && <LinearProgress className="playerSaving" />}
      {pendingMembers.length !== 0 && (
        <section className="manageCard pendingStrip">
          <h3>{pendingMembers.length === 1 ? "1 person wants to join" : `${pendingMembers.length} people want to join`}</h3>
          <ul className="manageList">
            {pendingMembers.map(player => (
              <li key={player.id ?? player.name}>
                <div className="manageListMain">{playerNames(player)}</div>
                <div className="manageActions">
                  <Button size="small" variant="outlined" color="error" onClick={() => handlePlayer(player, "deny")}>Deny</Button>
                  <Button size="small" variant="contained" color="success" onClick={() => handlePlayer(player, "approve")}>Approve</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="manageCard">
        <div className="playerHeader">
          <h3>League Players{leaguePlayers.length !== 0 && ` (${leaguePlayers.length})`}</h3>
          <IconButton aria-label="More player options" onClick={(e) => setPageMenu(e.currentTarget)}><MoreVertIcon /></IconButton>
          <Menu anchorEl={pageMenu} open={Boolean(pageMenu)} onClose={() => setPageMenu(null)}>
            <MenuItem onClick={() => { setPageMenu(null); handleSyncNames() }}>Sync UDisc names from accounts</MenuItem>
          </Menu>
        </div>
        {leaguePlayers.length > 5 && (
          <TextField
            size="small"
            fullWidth
            placeholder="Search by name, UDisc name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ marginBottom: 8 }}
          />
        )}
        {shownPlayers.length !== 0 ? (
          <ul className="manageList">
            {shownPlayers.map(player => (
              <li key={player.id ?? player.name}>
                <div className="manageListMain">
                  <Avatar className={`playerAvatar avatarTone${tone(player.name)}`}>{initials(player.name)}</Avatar>
                  {playerNames(player)}
                </div>
                <div className="playerTags">
                  {roles(player).filter(role => role.on).map(role => <Chip key={role.label} size="small" label={role.label} color={role.color} />)}
                  <Tooltip title="Edit player"><IconButton size="small" aria-label={`Edit ${player.name}`} onClick={() => handleEditPlayer(player)}><EditIcon fontSize="small" /></IconButton></Tooltip>
                  <Tooltip title="Remove from league"><IconButton size="small" color="error" aria-label={`Remove ${player.name} from the league`} onClick={() => handleKickPlayer(player)}><PersonRemoveIcon fontSize="small" /></IconButton></Tooltip>
                </div>
              </li>
            ))}
          </ul>
        ) : members.length === 0 ? (
          <>
            <Skeleton variant="rounded" animation="wave" height={40} style={{ marginBottom: 8 }} />
            <Skeleton variant="rounded" animation="wave" height={40} style={{ marginBottom: 8 }} />
            <Skeleton variant="rounded" animation="wave" height={40} />
          </>
        ) : (
          <i>{leaguePlayers.length === 0 ? "No players yet" : "No players match that search"}</i>
        )}
        <div className="playerAdd">
          {/* Only site admins are sent accounts from outside the league to pick from */}
          {usersNotInLeague.length > 0 ? (
            <>
              <Autocomplete
                size="small"
                fullWidth
                options={usersNotInLeague}
                value={toAdd}
                onChange={(_, user) => setAddUid(user?.uid ?? null)}
                getOptionLabel={(user) => user.email ? `${user.name} (${user.email})` : (user.name ?? "")}
                isOptionEqualToValue={(option, value) => option.uid === value.uid}
                noOptionsText="No matching accounts"
                renderInput={(params) => <TextField {...params} placeholder="Add a player: type a name or email" />}
              />
              <Button variant="contained" disabled={!toAdd} onClick={async () => { if (toAdd) { setAddUid(null); await handleAddPlayer(toAdd) } }}>Add</Button>
            </>
          ) : (
            <>
              <TextField
                size="small"
                fullWidth
                type="email"
                placeholder="Invite a player: their sign-in email"
                inputProps={{ "aria-label": "Email of the player to invite" }}
                value={addEmail}
                onChange={(e) => setAddEmail(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleAddByEmail() }}
              />
              <Button variant="contained" disabled={!addEmail.trim() || saving} onClick={handleAddByEmail}>Invite</Button>
            </>
          )}
        </div>
      </section>
      {invitedMembers.length !== 0 && (
        <section className="manageCard">
          <h3>Invited, not yet accepted ({invitedMembers.length})</h3>
          <ul className="manageList">
            {invitedMembers.map(player => (
              <li key={player.id ?? player.name}>
                <div className="manageListMain">{playerNames(player)}</div>
                <div className="manageActions">
                  <Button size="small" variant="outlined" onClick={() => handlePlayer(player, "uninvite")}>Cancel invitation</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {pastMembers.length !== 0 && (
        <Accordion disableGutters className="pastMembers">
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>Past members ({pastMembers.length})</AccordionSummary>
          <AccordionDetails>
            <ul className="manageList">
              {pastMembers.map(player => {
                const back = comeBackAction(player)
                return (
                  <li key={player.id ?? player.name}>
                    <div className="manageListMain">
                      {playerNames(player)}
                      <Chip size="small" label={player.membershipStatus === BANNED_STATUS ? "Banned" : player.membershipStatus === DENIED_STATUS ? "Denied" : "Removed"} color={statusColor(player.membershipStatus)} />
                    </div>
                    {back && <div className="manageActions"><Button size="small" variant="outlined" onClick={() => handlePlayer(player, back.action)}>{back.label}</Button></div>}
                  </li>
                )
              })}
            </ul>
          </AccordionDetails>
        </Accordion>
      )}
      <Dialog open={Boolean(editedMember)} onClose={() => setEditedMember(null)} fullWidth maxWidth="xs">
        <DialogTitle>Edit {editedMember?.name}</DialogTitle>
        <DialogContent>
          <FormControlLabel control={<Switch checked={editAdmin} onChange={(e) => setEditAdmin(e.target.checked)} />} label="Admin" />
          <FormControlLabel control={<Switch checked={editTreasurer} onChange={(e) => setEditTreasurer(e.target.checked)} />} label="Treasurer" />
          <DialogContentText style={{ marginTop: 8 }}>
            Enter their UDisc display name exactly as it appears on scorecards, plus any different name a league round or
            event exports them under.
          </DialogContentText>
          <TextField
            autoFocus
            fullWidth
            margin="dense"
            label="UDisc display name"
            value={uDiscName}
            onChange={(e) => setUDiscName(e.target.value)}
            error={Boolean(editError)}
            helperText={editError}
          />
          {UDISC_ALIAS_TYPES.map(({ key, label }) => (
            <TextField
              key={key}
              fullWidth
              margin="dense"
              label={label}
              placeholder="Same as above"
              value={uDiscAliases[key] || ''}
              onChange={(e) => setUDiscAliases({ ...uDiscAliases, [key]: e.target.value })}
            />
          ))}
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" onClick={() => setEditedMember(null)}>Cancel</Button>
          <Button variant="contained" onClick={saveUDiscName}>Save</Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        aria-labelledby="alert-dialog-title"
        aria-describedby="alert-dialog-description"
      >
        <DialogTitle id="alert-dialog-title">
          Remove {kickedMember.name} from the league
        </DialogTitle>
        <DialogContent>
          <DialogContentText id="alert-dialog-description">
            <p>When removing a user you have two options: you can permanently kick them and prevent them from rejoining your league or you can remove them and keep their rejoin options open.</p>
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" color="info" onClick={() => kickPlayer(kickedMember, false)}>Remove {kickedMember.name}</Button>
          <Button variant="contained" color="error" onClick={() => kickPlayer(kickedMember, true)} autoFocus>
            Ban {kickedMember.name}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  )
}