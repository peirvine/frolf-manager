import { useRef, useState } from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from '@mui/material'

import { shareImage } from '../../services/shareImage'
import type { PlayerSummary as Summary } from '../../services/treasuryService'
import type { DoinkPayment, Result } from '../../types'

export interface PlayerSummaryProps {
  leagueName: string
  totals: { collected: number; outstanding: number; owedToPlayers: number }
  players: Summary[]
  payments: Record<string, DoinkPayment> | null | undefined
  // When each person was last reminded, until they dismiss it
  reminders: Record<string, string> | null | undefined
  onRemind: (uids: string[]) => void
  onResult: (result: Result) => void
}

const owesCharges = (player: Summary) => player.charges.some(charge => !charge.paidAt)
const fileName = (...parts: string[]) => parts.join(' ').replace(/[^a-z0-9]+/gi, '-') + '.png'

const day = (date: string) => new Date(date).toLocaleDateString()

const netLabel = (net: number) => net > 0 ? `Gets $${net}` : net < 0 ? `Pays $${-net}` : "Even"
const netClass = (net: number) => net > 0 ? "gets" : net < 0 ? "owes" : "even"

function Line ({ label, note, amount, status }: { label: string; note?: string | number; amount: number; status: string }) {
  return (
    <li>
      <span>{label} {note !== undefined && <small>{note}</small>}</span>
      <span>${amount} <small>{status}</small></span>
    </li>
  )
}

function PlayerDetails ({ player, payments }: { player: Summary; payments: DoinkPayment[] }) {
  return (
    <>
      <p className={`detailNet ${netClass(player.net)}`}>
        {netLabel(player.net)} <small>Owes ${player.owes} · Owed ${player.owed}</small>
      </p>
      <h4>Charges</h4>
      {player.charges.length ? (
        <ul className="detailLines">
          {player.charges.map(charge => (
            <Line key={charge.id} label={charge.name} note={charge.season} amount={charge.amount} status={charge.paidAt ? `paid ${day(charge.paidAt)}` : "unpaid"} />
          ))}
        </ul>
      ) : <i>No charges</i>}
      {player.doinks && (
        <>
          <h4>Doinks</h4>
          <ul className="detailLines">
            <Line label="Total" amount={player.doinks.owed} status={player.doinks.due > 0 ? `$${player.doinks.due} not charged yet` : player.doinks.chargedUnpaid > 0 ? "charged above" : "paid"} />
            {payments.map((payment, index) => <Line key={index} label="Payment" note={day(payment.paidAt)} amount={payment.amount} status="received" />)}
          </ul>
        </>
      )}
      <h4>Owed to them</h4>
      {player.credits.length ? (
        <ul className="detailLines">
          {player.credits.map(credit => (
            <Line key={credit.id} label={credit.name} note={credit.season} amount={credit.amount} status={credit.paidAt ? `paid out ${day(credit.paidAt)}` : "not paid out"} />
          ))}
        </ul>
      ) : <i>Nothing</i>}
    </>
  )
}

// Payments are recorded on the other tabs; from here it can be shared and people reminded
export default function PlayerSummary ({ leagueName, totals, players, payments, reminders, onRemind, onResult }: PlayerSummaryProps) {
  const overviewRef = useRef<HTMLDivElement | null>(null)
  const invoiceRef = useRef<HTMLDivElement | null>(null)
  const today = new Date().toLocaleDateString()
  const toRemind = players.filter(owesCharges)

  const share = async (node: HTMLElement | null, name: string) => {
    if (!node) return
    try {
      await shareImage(node, name)
    } catch {
      onResult({ code: "error", message: "Could not make the image" })
    }
  }

  // The uid rather than the row, so an open dialog follows live changes
  const [selected, setSelected] = useState<string | null>(null)
  const player = players.find(item => item.uid === selected)

  return (
    <section className="manageCard">
      <h3>Player Summary</h3>
      {players.length === 0 ? (
        <i>No players yet</i>
      ) : (
        <div className="shareCapture" ref={overviewRef}>
        <p className="captureTitle">{leagueName} Treasury · {today}<small>Collected ${totals.collected} · Outstanding ${totals.outstanding} · Owed to players ${totals.owedToPlayers}</small></p>
        <TableContainer className="summaryTable">
          <Table aria-label="what each player owes and is owed">
            <TableHead>
              <TableRow>
                <TableCell>Player</TableCell>
                <TableCell align="right">Owes</TableCell>
                <TableCell align="right">Owed</TableCell>
                <TableCell align="right">Net</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {players.map(item => (
                <TableRow key={item.uid} hover onClick={() => setSelected(item.uid)}>
                  <TableCell component="th" scope="row">
                    {/* A button so the details can be opened from the keyboard; the click reaches the row */}
                    <button type="button" className="playerLink">{item.name}</button>
                  </TableCell>
                  <TableCell align="right" className={item.owes > 0 ? "owes" : "even"}>${item.owes}</TableCell>
                  <TableCell align="right" className={item.owed > 0 ? "gets" : "even"}>${item.owed}</TableCell>
                  <TableCell align="right" className={netClass(item.net)}>{netLabel(item.net)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        </div>
      )}
      {players.length > 0 && (
        <div className="manageActions">
          <Button size="small" variant="contained" onClick={() => share(overviewRef.current, fileName(leagueName, 'treasury'))}>Share Overview</Button>
          <Button size="small" variant="outlined" disabled={toRemind.length === 0} onClick={() => onRemind(toRemind.map(item => item.uid))}>Remind Everyone With Unpaid Charges</Button>
        </div>
      )}
      <small className="summaryKey">Select a player to see the details.</small>
      <Dialog open={Boolean(player)} onClose={() => setSelected(null)} fullWidth maxWidth="xs" className="playerDetails">
        {player && (
          <>
            <DialogTitle>{player.name}</DialogTitle>
            <DialogContent>
              <div className="shareCapture" ref={invoiceRef}>
                <p className="captureTitle">Invoice · {player.name}<small>{leagueName} · {today}</small></p>
                <PlayerDetails player={player} payments={Object.values(payments || {}).filter(payment => player.doinks?.keys.includes(payment.player))} />
              </div>
              {reminders?.[player.uid] && <small>Reminded {day(reminders[player.uid])}, not yet dismissed</small>}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => share(invoiceRef.current, fileName(leagueName, 'invoice', player.name))}>Share Invoice</Button>
              <Button disabled={!owesCharges(player)} onClick={() => onRemind([player.uid])}>Send Reminder</Button>
              <Button onClick={() => setSelected(null)}>Close</Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </section>
  )
}
