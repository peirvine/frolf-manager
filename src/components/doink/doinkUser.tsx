import {useState, useEffect} from 'react'

import { IconButton, Alert, Snackbar, type AlertColor } from '@mui/material'
import type { DoinkPlayer } from '../../types'
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';

import { updateDoinkBalanceV3, logDoinkEvent } from '../../firebase'
import './doinkUser.scss'


export interface DoinkUserProps {
  player: DoinkPlayer
  playerKey: string
  league: string | null
  maxDoink: number | string
  // The signed-in person's uid
  user?: string
  isAdmin?: boolean
}

export default function DoinkUser(props: DoinkUserProps) {
  const player = props.player
  const isUser = player.uid === props.user || props.isAdmin
  const maxDoink = Number(props.maxDoink)
  const [doinkHolder, setDoinkHolder] = useState(Number(player.doinks))
  const [open, setOpen] = useState(false)
  const [variant, setVariant] = useState<AlertColor>('info')
  const [alertMessage, setAlertMessage] = useState('')
  useEffect(() => {
    setDoinkHolder(Number(props.player.doinks))
  }, [props.player.doinks])

  const reportDoink = (action: "up" | "down") => {
    const league = props.league
    if (!league) return
    let newBalance: number
    if (action === "up") {
      newBalance = doinkHolder + 1
    } else {
      newBalance = doinkHolder - 1
    }

    // A removal only comes off the next round if there's something waiting there
    const roundChange = action === "up" ? 1 : roundDoinks > 0 ? -1 : 0

    updateDoinkBalanceV3(league, props.playerKey, newBalance, roundChange).then(res => {
          if (res.code === "success") {
            logDoinkEvent({
              league,
              action: action === "up" ? "add" : "remove",
              new_balance: newBalance,
              admin_edit: player.uid !== props.user
            })
            setOpen(true)
            setVariant('success')
            setAlertMessage('Doink Updated')
          } else {
            setOpen(true)
            setVariant('error')
            setAlertMessage('Doink not updated, please refresh and try again')
          }
        })
      setDoinkHolder(newBalance)
  }

  const roundDoinks = Math.max(0, Number(player.roundDoinks) || 0)
  const isMe = player.uid === props.user
  const capPercent = maxDoink ? Math.min(100, (doinkHolder / maxDoink) * 100) : 0

  return (
    <li className={isMe ? "doinkPlayer isMe" : "doinkPlayer"}>
      <Snackbar open={open} autoHideDuration={6000} onClose={() => setOpen(false)}>
        <Alert onClose={() => setOpen(false)} severity={variant} sx={{ width: '100%' }}>
          {alertMessage}
        </Alert>
      </Snackbar>
      <div className="doinkPlayerInfo">
        <strong>{player.name}{isMe && <span className="doinkYou">You</span>}</strong>
        <small className="doinkWaiting">{roundDoinks} ready for the next round</small>
        {/* How close they are to the season cap */}
        <div className="doinkBar" title={`${doinkHolder} of ${maxDoink}`}>
          <span style={{ width: `${capPercent}%` }} />
        </div>
      </div>
      <div className="doinkStepper">
        <IconButton aria-label={`remove a doink from ${player.name}`} size="small" onClick={() => reportDoink("down")} disabled={!isUser || doinkHolder === 0}>
          <RemoveIcon fontSize="inherit" />
        </IconButton>
        <span className="doinkCount">{doinkHolder}</span>
        <IconButton aria-label={`add a doink for ${player.name}`} size="small" onClick={() => reportDoink("up")} disabled={!isUser || doinkHolder >= maxDoink}>
          <AddIcon fontSize="inherit" />
        </IconButton>
      </div>
    </li>
  )
}
