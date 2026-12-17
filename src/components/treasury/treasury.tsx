import { useState } from 'react'
import { Link, Navigate, useLocation } from "react-router-dom"
import { Tabs, Tab, Box, Snackbar, Alert } from '@mui/material'

import DoinkCollection from './doinkCollection'
import FeesManager from './feesManager'
import CreditsManager from './creditsManager'
import PlayerSummary from './playerSummary'
import DoinkManager from '../userDashboard/doinkManager'
import LockedFeature from '../plans/lockedFeature'
import { useLeague } from '../../context/leagueContext'
import { useFeatures } from '../../context/leagueData'
import { useLive } from '../../context/liveStore'
import { isMember } from '../../services/members'
import { sendReminders } from '../../firebase'
import { doinkBalances, playerSummaries, treasuryTotals, type DoinksCharged } from '../../services/treasuryService'
import type { ManagedLeague } from '../userDashboard/manageLeague'
import type { Credit, DoinkPayment, DoinkPlayer, Fee, LeagueInfo, LeagueMember, Result } from '../../types'

import '../userDashboard/userDashboard.scss'
import './treasury.scss'

function TreasuryPage ({ leagueId, leagueName, isAdmin }: ManagedLeague & { isAdmin: boolean }) {
  const features = useFeatures(leagueId)
  const info = useLive<LeagueInfo>(`${leagueId}/info`)
  const members = useLive<Record<string, LeagueMember | null> | LeagueMember[]>(`${leagueId}/players`)
  const fees = useLive<Record<string, Fee>>(`${leagueId}/treasury/fees`)
  const credits = useLive<Record<string, Credit>>(`${leagueId}/treasury/credits`)
  const players = useLive<Record<string, DoinkPlayer>>(`${leagueId}/doinkfund/players`)
  const payments = useLive<Record<string, DoinkPayment>>(`${leagueId}/doinkfund/payments`)
  const maxDoink = useLive<number | string>(`${leagueId}/doinkfund/maxDoink`)
  const charged = useLive<DoinksCharged>(`${leagueId}/doinkfund/charged`)
  const reminders = useLive<Record<string, string>>(`${leagueId}/treasury/reminders`)
  const [tab, setTab] = useState(0)
  const [notice, setNotice] = useState<Result | null>(null)

  const doinksOn = Boolean(info.value?.doinkFund) && features.has("doinkFund")
  const balances = doinksOn ? doinkBalances(players.value, payments.value, maxDoink.value ?? 50, fees.value, charged.value) : []
  const totals = treasuryTotals(fees.value, balances)
  const leagueMembers = Object.values(members.value || {}).filter(isMember)
  const summaries = playerSummaries(leagueMembers, fees.value, balances, credits.value)
  const owedToPlayers = Math.round(summaries.reduce((sum, player) => sum + player.owed, 0) * 100) / 100
  const locked = <LockedFeature>The doink fund is part of the Plus plan.</LockedFeature>

  if (!features.has("treasury")) {
    return (
      <div className="manage treasury">
        <Link to="/dashboard" className="manageBack">← Back to dashboard</Link>
        <h1>{leagueName} Treasury</h1>
        <LockedFeature>The treasury is part of the Plus plan. Your records are saved and will show again if you upgrade.</LockedFeature>
      </div>
    )
  }

  return (
    <div className="manage treasury">
      <Link to="/dashboard" className="manageBack">← Back to dashboard</Link>
      <h1>{leagueName} Treasury</h1>
      <Snackbar open={Boolean(notice)} autoHideDuration={6000} onClose={() => setNotice(null)}>
        {notice ? <Alert severity={notice.code} onClose={() => setNotice(null)}>{notice.message}</Alert> : undefined}
      </Snackbar>
      <div className="treasuryTotals">
        <div className="manageCard"><span>Collected</span><strong>${totals.collected}</strong></div>
        <div className="manageCard"><span>Outstanding</span><strong>${totals.outstanding}</strong></div>
        <div className="manageCard"><span>Owed to players</span><strong>${owedToPlayers}</strong></div>
      </div>
      <Box sx={{ borderBottom: 1, borderColor: 'divider', marginBottom: 2 }}>
        <Tabs value={tab} onChange={(event, value: number) => setTab(value)} aria-label="treasury sections" variant="scrollable" allowScrollButtonsMobile>
          <Tab label="summary" />
          <Tab label="dues & fees" />
          <Tab label="collect doinks" />
          <Tab label="doink fund" />
        </Tabs>
      </Box>
      {tab === 0 && <PlayerSummary
        leagueName={leagueName}
        totals={{ ...totals, owedToPlayers }}
        players={summaries}
        payments={payments.value}
        reminders={reminders.value}
        onRemind={async uids => setNotice(await sendReminders(leagueId, uids))}
        onResult={setNotice}
      />}
      {tab === 1 && (
        <>
          <FeesManager
            league={leagueId}
            season={info.value?.currentSeason ?? ""}
            fees={fees.value}
            members={leagueMembers}
            onResult={setNotice}
          />
          <CreditsManager league={leagueId} season={info.value?.currentSeason ?? ""} credits={credits.value} members={leagueMembers} onResult={setNotice} />
        </>
      )}
      {tab === 2 && (!features.has("doinkFund") ? locked
        : !info.value?.doinkFund ? <section className="manageCard">This league doesn't use a doink fund.</section>
        : <DoinkCollection league={leagueId} season={info.value?.currentSeason ?? ""} balances={balances} payments={payments.value} onResult={setNotice} />)}
      {tab === 3 && (features.has("doinkFund") ? <DoinkManager league={leagueId} canEnable={isAdmin} /> : locked)}
    </div>
  )
}

export default function Treasury () {
  const location = useLocation()
  const state = location.state as ManagedLeague | null
  const { userData, isSiteAdmin } = useLeague()

  // Opened directly (e.g. a refresh) there's no league to manage
  if (!state) return <Navigate to="/dashboard" />
  if (!userData) return null

  const entry = Object.values(userData.leagues || {}).find(league => league?.id === state.leagueId)
  const isAdmin = isSiteAdmin || entry?.membershipStatus === "Admin"
  const isTreasurer = Boolean(entry?.isTreasurer) && entry?.membershipStatus === "Member"
  // The database rules are what enforce this; this just avoids showing a page whose buttons would all fail
  if (!isAdmin && !isTreasurer) return <Navigate to="/dashboard" />

  return <TreasuryPage leagueId={state.leagueId} leagueName={state.leagueName} isAdmin={isAdmin} />
}
