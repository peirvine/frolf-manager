import { useState } from 'react'
import { Alert, Backdrop, Button, Chip, CircularProgress, Snackbar, ToggleButton, ToggleButtonGroup } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import type { AlertColor } from '@mui/material'
import type { StripePageResult } from '../../firebase'
import type { BillingSummary, Result } from '../../types'
import { useLive } from '../../context/liveStore'
import { useFeatures } from '../../context/leagueData'
import { startCheckout, openBillingPortal } from '../../firebase'
import { PLANS, PLAN_FEATURES, PLAN_DETAILS, BASE_FEATURES, FEATURE_LABELS, planLabel } from '../../services/plans'

const day = (iso: string | null | undefined) => new Date(iso ?? "").toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })

// One line on where the subscription stands, from the summary the billing webhook keeps on the league
const statusLine = (summary: BillingSummary | null): { severity: AlertColor; text: string } | null => {
  if (!summary?.status) return null
  const { status, trialEndsAt, renewsAt, cancelAtPeriodEnd, endsAt, accessUntil } = summary
  // A cancelled subscription keeps going until the end of what's paid for (or the trial), then stops
  if ((status === "trialing" || status === "active") && cancelAtPeriodEnd) {
    const ends = endsAt || renewsAt
    return status === "trialing"
      ? { severity: "warning", text: `Cancelled. Your free trial and Plus end on ${day(ends)}, and you won't be charged.` }
      : { severity: "warning", text: `Cancelled. Plus stays until ${day(ends)}.` }
  }
  if (status === "trialing") return { severity: "info", text: `Free trial until ${day(trialEndsAt)}, then billing starts.` }
  if (status === "active") return { severity: "success", text: `Renews on ${day(renewsAt)}.` }
  if (status === "past_due" || status === "unpaid") return { severity: "error", text: `Your last payment failed. Update your card by ${day(accessUntil)} to keep Plus.` }
  if (status === "canceled") return { severity: "warning", text: accessUntil ? `Subscription ended. Plus stays until ${day(accessUntil)}.` : "Subscription ended." }
  return null
}

// A league's billing: the plan it's on, what each plan includes, and Stripe for paying. Stripe's own pages take the
// payment and handle cards, invoices and cancelling; the plan itself is changed only by the billing webhook.
export default function LeagueBilling ({ league }: { league: string }) {
  const { plan } = useFeatures(league)
  const summary = useLive<BillingSummary>(`${league}/info/billingSummary`).value
  const [interval, setInterval] = useState<"month" | "year">("year")
  const [notice, setNotice] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)

  const go = async (open: () => Promise<StripePageResult>) => {
    setBusy(true)
    const res = await open()
    if (res.code === "success") return window.location.assign(res.url)
    setNotice({ code: "error", message: res.message })
    setBusy(false)
  }

  const status = statusLine(summary)
  const subscribed = Boolean(summary?.status)
  const plans = PLANS.filter(p => PLAN_DETAILS[p.id]?.listed || p.id === plan)

  return (
    <>
      {/* Stays up until the browser leaves for Stripe; an error clears it */}
      <Backdrop open={busy} sx={{ zIndex: theme => theme.zIndex.modal + 1, color: '#fff', flexDirection: 'column', gap: 2 }}>
        <CircularProgress color="inherit" />
        <strong>Taking you to Stripe. Please wait.</strong>
      </Backdrop>
      <Snackbar open={Boolean(notice)} autoHideDuration={6000} onClose={() => setNotice(null)}>
        {notice ? <Alert severity={notice.code} onClose={() => setNotice(null)}>{notice.message}</Alert> : undefined}
      </Snackbar>
      <section className="manageCard">
        <h3>Billing</h3>
        <p className="manageIntro">Your league is on the <strong>{planLabel(plan)}</strong> plan. One price covers the whole league.</p>
        {status && <Alert severity={status.severity}>{status.text}</Alert>}
        {subscribed && (
          <Button style={{ marginTop: 12 }} variant="outlined" disabled={busy} onClick={() => go(() => openBillingPortal(league))}>
            Manage billing
          </Button>
        )}
      </section>
      {plans.map(p => {
        const details = PLAN_DETAILS[p.id]
        const features = [...BASE_FEATURES, ...(PLAN_FEATURES[p.id] || []).map(feature => FEATURE_LABELS[feature])]
        const buyable = p.id === "plus" && plan !== "plus" && plan !== "founding"
        return (
          <section className="manageCard" key={p.id}>
            <h3>{p.label} {p.id === plan && <Chip size="small" color="success" label="Current plan" />}</h3>
            {details.price && <strong>{details.price}</strong>}
            {details.priceNote && <div><small>{details.priceNote}</small></div>}
            <ul style={{ listStyle: 'none', padding: 0 }}>
              {features.map(feature => <li key={feature} style={{ display: 'flex', gap: 8 }}><CheckIcon fontSize="small" />{feature}</li>)}
            </ul>
            {buyable && (
              <>
                <ToggleButtonGroup size="small" exclusive value={interval} onChange={(e, value: "month" | "year" | null) => value && setInterval(value)} style={{ marginBottom: 12 }}>
                  <ToggleButton value="year">$50 / year</ToggleButton>
                  <ToggleButton value="month">$5 / month</ToggleButton>
                </ToggleButtonGroup>
                <div>
                  <Button variant="contained" disabled={busy} onClick={() => go(() => startCheckout(league, interval))}>
                    {summary?.status ? "Subscribe to Plus" : "Start 30-day free trial"}
                  </Button>
                </div>
              </>
            )}
          </section>
        )
      })}
    </>
  )
}
