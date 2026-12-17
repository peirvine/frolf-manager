import { useState } from 'react'
import { Button, LinearProgress } from '@mui/material'

import { addDoinkCharge, deleteDoinkPayment } from '../../firebase'
import type { DoinkBalance } from '../../services/treasuryService'
import type { DoinkPayment, FeeMember, Result } from '../../types'
import useConfirm from '../confirmDialog/useConfirm'

export interface DoinkCollectionProps {
  league: string
  season: string | number
  balances: DoinkBalance[]
  payments: Record<string, DoinkPayment> | null | undefined
  onResult: (result: Result) => void
}

const shortDate = (date: string) => new Date(date).toLocaleDateString()

const cents = (value: number) => Math.round(value * 100) / 100

export default function DoinkCollection ({ league, season, balances, payments, onResult }: DoinkCollectionProps) {
  const { confirm, confirmDialog } = useConfirm()
  const history = Object.entries(payments || {})
  const owing = balances.filter(balance => balance.due > 0)
  const unpaid = balances.filter(balance => balance.due === 0 && balance.chargedUnpaid > 0)
  const settled = balances.filter(balance => balance.due === 0 && balance.chargedUnpaid === 0)
  const owed = cents(balances.reduce((sum, balance) => sum + balance.owed, 0))
  const collected = cents(balances.reduce((sum, balance) => sum + balance.paid + balance.chargedPaid, 0))

  // What had been charged when the last collection was sent. The button stays off until the new total shows, so a
  // second click can't charge the same doinks twice.
  const [sentAt, setSentAt] = useState<number | null>(null)
  const charged = balances.reduce((sum, balance) => sum + balance.chargedPaid + balance.chargedUnpaid, 0)

  const collect = async () => {
    setSentAt(charged)
    const now = new Date()
    const members: Record<string, FeeMember> = {}
    // Someone who joined the fund twice owes both balances
    for (const { uid, due } of owing) members[uid] = { assigned: true, amount: cents((members[uid]?.amount ?? 0) + due) }
    const result = await addDoinkCharge(league, Object.fromEntries(owing.map(balance => [balance.key, balance.due])), {
      name: `Doink Collection on ${now.toLocaleDateString()}`, season, createdAt: now.toISOString(), members,
    })
    if (result.code !== "success") setSentAt(null)
    onResult(result)
  }

  const undo = async (id: string, name: string, payment: DoinkPayment) => {
    if (!await confirm({ title: `Remove the $${payment.amount} payment from ${name}?`, confirmLabel: "Remove", destructive: true })) return
    onResult(await deleteDoinkPayment(league, id))
  }

  const group = (heading: string, rows: DoinkBalance[], amount: (balance: DoinkBalance) => number) => rows.length > 0 && (
    <div>
      <h4>{heading}</h4>
      <ul aria-label={heading}>
        {rows.map(balance => (
          <li key={balance.key}>
            <div className="doinkRow">
              <span>
                {balance.name}
                <em>
                  Owes ${balance.owed} · Paid ${cents(balance.paid + balance.chargedPaid)}
                  {balance.due > 0 && balance.chargedUnpaid > 0 && ` · $${balance.chargedUnpaid} on a charge`}
                </em>
                {history.filter(([, payment]) => payment.player === balance.key).map(([id, payment]) => (
                  <em key={id}>
                    ${payment.amount} on {shortDate(payment.paidAt)}
                    <Button size="small" color="error" aria-label={`remove $${payment.amount} payment from ${balance.name}`} onClick={() => undo(id, balance.name, payment)}>Undo</Button>
                  </em>
                ))}
              </span>
              <span>${amount(balance)}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )

  return (
    <section className="manageCard checklist" aria-label="Collect Doinks">
      <div className="checklistHeading">
        <h3>Doinks</h3>
        <Button variant="contained" size="small" onClick={collect} disabled={owing.length === 0 || sentAt === charged}>Collect Doinks</Button>
      </div>
      {balances.length === 0 ? (
        <i>No one has joined the doink fund yet</i>
      ) : (
        <>
          <p className="checklistProgress">${collected} of ${owed} collected</p>
          <LinearProgress variant="determinate" color="success" value={owed > 0 ? Math.min(100, collected / owed * 100) : 0} aria-label="doinks collected" />
          {group("Not charged yet", owing, balance => balance.due)}
          {group("Charged, unpaid", unpaid, balance => balance.chargedUnpaid)}
          {group("Settled", settled, balance => cents(balance.paid + balance.chargedPaid))}
          {unpaid.length > 0 && <small className="summaryKey">Mark charges paid under dues &amp; fees.</small>}
        </>
      )}
      {confirmDialog}
    </section>
  )
}
