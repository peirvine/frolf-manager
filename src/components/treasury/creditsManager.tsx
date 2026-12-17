import { useState } from 'react'
import { Button, IconButton, TextField, InputAdornment, MenuItem, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { Add, DeleteOutline } from '@mui/icons-material'

import { CheckRows } from './checklist'
import { addCredit, deleteCredit, setCreditPaid } from '../../firebase'
import type { Credit, LeagueMember, Result } from '../../types'
import useConfirm from '../confirmDialog/useConfirm'

export interface CreditsManagerProps {
  league: string
  season: string | number
  credits: Record<string, Credit> | null | undefined
  members: LeagueMember[]
  onResult: (result: Result) => void
}

const ACTIVE = ["Member", "Admin"]
const nameOf = (member: LeagueMember | undefined) => member?.name || member?.uDiscDisplayName || "Former member"

function NewAmount ({ league, season, active, onResult, onClose }: { league: string; season: string | number; active: LeagueMember[]; onResult: (result: Result) => void; onClose: () => void }) {
  const [player, setPlayer] = useState("")
  const [name, setName] = useState("")
  const [amount, setAmount] = useState("")

  const create = async () => {
    const value = Number(amount)
    if (player === "" || name.trim() === "" || !(value > 0)) {
      onResult({ code: "error", message: "Pick a player and enter what it's for and an amount above $0" })
      return
    }
    const result = await addCredit(league, { player, name: name.trim(), amount: value, season, createdAt: new Date().toISOString() })
    if (result.code === "success") onClose()
    onResult(result)
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Money Owed to a Player</DialogTitle>
      <DialogContent>
        <div className="chargeForm">
          <TextField select label="Player" value={player} onChange={(e) => setPlayer(e.target.value)}>
            {active.map(member => <MenuItem key={member.id} value={member.id}>{nameOf(member)}</MenuItem>)}
          </TextField>
          <TextField label="What it's for" placeholder="Tournament winnings, reimbursement…" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField
            label="Amount owed"
            inputProps={{ inputMode: "decimal" }}
            InputProps={{ startAdornment: <InputAdornment position="start">$</InputAdornment> }}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={create}>Add Amount Owed</Button>
      </DialogActions>
    </Dialog>
  )
}

export default function CreditsManager ({ league, season, credits, members, onResult }: CreditsManagerProps) {
  const { confirm, confirmDialog } = useConfirm()
  const [adding, setAdding] = useState(false)
  const byId = new Map(members.map(member => [member.id, member]))
  const active = members.filter(member => ACTIVE.includes(member.membershipStatus ?? ""))

  const rows = Object.entries(credits || {})
    .sort(([, a], [, b]) => b.createdAt.localeCompare(a.createdAt))
    .map(([id, credit]) => ({ key: id, name: nameOf(byId.get(credit.player)), note: `${credit.name} · ${credit.season}`, amount: credit.amount, doneAt: credit.paidAt }))

  const remove = async (id: string) => {
    const credit = credits?.[id]
    if (credit && await confirm({ title: `Delete ${credit.name} for ${nameOf(byId.get(credit.player))}?`, confirmLabel: "Delete", destructive: true })) onResult(await deleteCredit(league, id))
  }

  return (
    <>
      <section className="manageCard checklist" aria-label="Money Owed to Players">
        <div className="checklistHeading">
          <h3>Money Owed to Players</h3>
          <Button size="small" variant="outlined" startIcon={<Add />} onClick={() => setAdding(true)}>Add Amount</Button>
        </div>
        {rows.length === 0 ? <i>Nothing owed to players</i> : (
          <CheckRows
            label="Money owed to players"
            rows={rows}
            words={{ open: "Owed", done: "Paid out", progress: "paid out" }}
            onToggle={async row => onResult(await setCreditPaid(league, row.key, row.doneAt ? null : new Date().toISOString()))}
            extra={row => (
              <IconButton size="small" aria-label={`delete ${row.name}'s $${row.amount}`} onClick={() => remove(row.key)}><DeleteOutline fontSize="small" /></IconButton>
            )}
          />
        )}
      </section>
      {adding && <NewAmount league={league} season={season} active={active} onResult={onResult} onClose={() => setAdding(false)} />}
      {confirmDialog}
    </>
  )
}
