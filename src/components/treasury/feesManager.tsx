import { useState } from 'react'
import { Button, TextField, InputAdornment, Checkbox, FormControlLabel, FormGroup, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem } from '@mui/material'

import Checklist from './checklist'
import { addFee, deleteFee, sendReminders, setFeeAssigned, setFeePaid } from '../../firebase'
import { amountFor } from '../../services/treasuryService'
import type { Fee, LeagueMember, Result } from '../../types'
import useConfirm from '../confirmDialog/useConfirm'

export interface FeesManagerProps {
  league: string
  season: string | number
  fees: Record<string, Fee> | null | undefined
  // Everyone in the league's list, including people who have since left, so their charges keep a name
  members: LeagueMember[]
  onResult: (result: Result) => void
}

const ACTIVE = ["Member", "Admin"]
const nameOf = (member: LeagueMember | undefined) => member?.name || member?.uDiscDisplayName || "Former member"
const day = (date: string) => new Date(date).toLocaleDateString()

function NewCharge ({ league, season, active, onResult, onClose }: { league: string; season: string | number; active: LeagueMember[]; onResult: (result: Result) => void; onClose: () => void }) {
  const [name, setName] = useState("")
  const [amount, setAmount] = useState("")
  // Everyone is picked to start with (dues); untick to charge only some
  const [skipped, setSkipped] = useState<string[]>([])
  const picked = active.filter(member => !skipped.includes(member.id))

  const create = async () => {
    const value = Number(amount)
    if (name.trim() === "" || !(value > 0) || picked.length === 0) {
      onResult({ code: "error", message: "Enter a name, an amount above $0 and at least one player" })
      return
    }
    const result = await addFee(league, {
      name: name.trim(), amount: value, season, createdAt: new Date().toISOString(),
      members: Object.fromEntries(picked.map(member => [member.id, { assigned: true as const }])),
    })
    if (result.code === "success") onClose()
    onResult(result)
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>New Charge</DialogTitle>
      <DialogContent>
        <div className="chargeForm">
          <TextField label="Name" placeholder="League dues, tournament entry…" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField
            label="Amount per player"
            inputProps={{ inputMode: "decimal" }}
            InputProps={{ startAdornment: <InputAdornment position="start">$</InputAdornment> }}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <div>
            <Button size="small" onClick={() => setSkipped([])}>Select all</Button>
            <Button size="small" onClick={() => setSkipped(active.map(member => member.id))}>Select none</Button>
            <FormGroup row>
              {active.map(member => (
                <FormControlLabel
                  key={member.id}
                  label={nameOf(member)}
                  control={<Checkbox checked={!skipped.includes(member.id)} onChange={(e) => setSkipped(e.target.checked ? skipped.filter(id => id !== member.id) : [...skipped, member.id])} />}
                />
              ))}
            </FormGroup>
          </div>
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={create}>Add Charge</Button>
      </DialogActions>
    </Dialog>
  )
}

// "Doink Collection on 12/17/2026" and the like are too long for a chip
const shortName = (name: string) => name.replace(/^Doink Collection on (\d+\/\d+)\/\d+$/, "Doinks $1")

export default function FeesManager ({ league, season, fees, members, onResult }: FeesManagerProps) {
  const { confirm, confirmDialog } = useConfirm()
  const [adding, setAdding] = useState(false)
  // The charge whose players are being changed, by id so the dialog follows live changes
  const [managing, setManaging] = useState<string | null>(null)
  const active = members.filter(member => ACTIVE.includes(member.membershipStatus ?? ""))
  const byId = new Map(members.map(member => [member.id, member]))
  const newestFirst = Object.entries(fees || {}).sort(([, a], [, b]) => b.createdAt.localeCompare(a.createdAt))
  const items = newestFirst.map(([id, fee]) => ({
    id,
    label: shortName(fee.name),
    title: fee.name,
    rows: Object.entries(fee.members || {})
      .map(([uid, entry]) => ({ key: uid, name: nameOf(byId.get(uid)), amount: amountFor(fee, entry), doneAt: entry.paidAt }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }))
  const open = managing ? fees?.[managing] : undefined
  // With an amount per person there's no amount to give someone added later
  const unassigned = open && open.amount !== undefined ? active.filter(member => !open.members?.[member.id]) : []

  const remove = async (id: string, name: string) => {
    if (await confirm({ title: `Delete ${name}?`, message: "Its record of who paid is deleted too.", confirmLabel: "Delete", destructive: true })) onResult(await deleteFee(league, id))
  }

  const unassign = async (id: string, uid: string, paid: boolean) => {
    if (!paid || await confirm({ title: `Remove ${nameOf(byId.get(uid))}?`, message: "They are marked paid. The charge and that record are both removed.", confirmLabel: "Remove", destructive: true })) onResult(await setFeeAssigned(league, id, uid, false))
  }

  const markAll = async (id: string, uids: string[]) => {
    if (!await confirm({ title: `Mark all ${uids.length} as paid?`, confirmLabel: "Mark Paid" })) return
    const now = new Date().toISOString()
    const results = await Promise.all(uids.map(uid => setFeePaid(league, id, uid, now)))
    onResult(results.find(result => result.code !== "success") ?? results[0])
  }

  return (
    <>
      <Checklist
        heading="Charges"
        addLabel="New Charge"
        onAdd={() => setAdding(true)}
        emptyText="No charges yet"
        items={items}
        words={{ open: "Unpaid", done: "Paid", progress: "collected" }}
        onToggle={async (item, row) => onResult(await setFeePaid(league, item.id, row.key, row.doneAt ? null : new Date().toISOString()))}
        menu={item => [
          { label: "Add or remove players", run: () => setManaging(item.id) },
          { label: "Delete charge", run: () => remove(item.id, item.title) },
        ]}
        actions={item => {
          const unpaid = item.rows.filter(row => !row.doneAt).map(row => row.key)
          return unpaid.length > 0 && (
            <>
              <Button size="small" variant="outlined" onClick={async () => onResult(await sendReminders(league, unpaid))}>Remind Unpaid</Button>
              <Button size="small" onClick={() => markAll(item.id, unpaid)}>Mark All Paid</Button>
            </>
          )
        }}
      />
      {adding && <NewCharge league={league} season={season} active={active} onResult={onResult} onClose={() => setAdding(false)} />}
      <Dialog open={Boolean(open)} onClose={() => setManaging(null)} fullWidth maxWidth="xs">
        {managing && open && (
          <>
            <DialogTitle>{open.name}</DialogTitle>
            <DialogContent>
              <ul className="manageList">
                {Object.entries(open.members || {}).map(([uid, entry]) => (
                  <li key={uid}>
                    <div className="manageListMain">
                      <div className="playerNames">
                        <strong>{nameOf(byId.get(uid))}</strong>
                        <small>${amountFor(open, entry)} · {entry.paidAt ? `paid ${day(entry.paidAt)}` : "unpaid"}</small>
                      </div>
                      <Button size="small" color="error" aria-label={`remove ${nameOf(byId.get(uid))} from this charge`} onClick={() => unassign(managing, uid, Boolean(entry.paidAt))}>Remove</Button>
                    </div>
                  </li>
                ))}
              </ul>
              {unassigned.length > 0 && (
                <TextField select fullWidth size="small" margin="normal" label="Add a player" value="" onChange={async (e) => onResult(await setFeeAssigned(league, managing, e.target.value, true))}>
                  {unassigned.map(member => <MenuItem key={member.id} value={member.id}>{nameOf(member)}</MenuItem>)}
                </TextField>
              )}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setManaging(null)}>Close</Button>
            </DialogActions>
          </>
        )}
      </Dialog>
      {confirmDialog}
    </>
  )
}
