import { Alert, Button, Stack } from '@mui/material'

import { dismissReminder } from '../../firebase'
import { useLeague } from '../../context/leagueContext'
import { useFeatures } from '../../context/leagueData'
import { useLive } from '../../context/liveStore'
import { unpaidCharges } from '../../services/treasuryService'
import type { Fee } from '../../types'

function LeagueReminder ({ league, name, uid }: { league: string; name: string; uid: string }) {
  const features = useFeatures(league)
  const reminder = useLive<string>(`${league}/treasury/reminders/${uid}`)
  const fees = useLive<Record<string, Fee>>(reminder.value ? `${league}/treasury/fees` : null)
  const charges = unpaidCharges(fees.value, uid)
  // Nothing to say once it's been paid, even if the reminder was never dismissed
  if (!features.has("treasury") || !reminder.value || charges.length === 0) return null
  const total = Math.round(charges.reduce((sum, charge) => sum + charge.amount, 0) * 100) / 100

  return (
    <Alert
      severity="info"
      variant="outlined"
      sx={{ backgroundColor: '#fff', boxShadow: 2 }}
      action={<Button size="small" color="inherit" aria-label={`dismiss ${name} reminder`} onClick={() => dismissReminder(league, uid)}>Got it</Button>}
    >
      Reminder from {name}: you owe ${total} ({charges.map(charge => charge.name).join(', ')}).
    </Alert>
  )
}

// A small note in the corner for anyone a treasurer has reminded. It doesn't block the page.
export default function ReminderNotice () {
  const { user, activeLeagues, leagueNames } = useLeague()
  if (!user) return null

  return (
    <Stack spacing={1} sx={{ position: 'fixed', right: 16, bottom: 16, left: { xs: 16, sm: 'auto' }, maxWidth: { sm: 360 }, zIndex: 1200 }}>
      {activeLeagues.map(league => <LeagueReminder key={league.id} league={league.id} name={leagueNames[league.id] || league.id} uid={user.uid} />)}
    </Stack>
  )
}
