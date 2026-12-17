import { useState, type ReactNode } from 'react'
import { Button, Checkbox, Chip, IconButton, LinearProgress, Menu, MenuItem } from '@mui/material'
import { Add, MoreHoriz } from '@mui/icons-material'

export interface ChecklistRow {
  key: string
  name: string
  amount: number
  // When it was ticked off; missing while it's still open
  doneAt?: string
  // A second line under the name
  note?: string
}

type Words = { open: string; done: string; progress: string }

export interface ChecklistItem {
  id: string
  // Short, for the chip
  label: string
  title: string
  rows: ChecklistRow[]
}

export interface ChecklistProps {
  heading: string
  addLabel: string
  onAdd: () => void
  emptyText: string
  // Newest first
  items: ChecklistItem[]
  words: Words
  onToggle: (item: ChecklistItem, row: ChecklistRow) => void
  menu: (item: ChecklistItem) => Array<{ label: string; run: () => void }>
  actions?: (item: ChecklistItem) => ReactNode
}

const total = (rows: ChecklistRow[]) => Math.round(rows.reduce((sum, row) => sum + row.amount, 0) * 100) / 100
const openCount = (item: ChecklistItem) => item.rows.filter(row => !row.doneAt).length

export interface CheckRowsProps {
  // Names the progress bar
  label: string
  rows: ChecklistRow[]
  words: Words
  onToggle: (row: ChecklistRow) => void
  // Extra control at the end of a row
  extra?: (row: ChecklistRow) => ReactNode
}

// How much is ticked off, then the open rows above the finished ones
export function CheckRows ({ label, rows, words, onToggle, extra }: CheckRowsProps) {
  const ticked = total(rows.filter(row => row.doneAt))
  const all = total(rows)

  return (
    <>
      <p className="checklistProgress">${ticked} of ${all} {words.progress}</p>
      <LinearProgress variant="determinate" color="success" value={all > 0 ? ticked / all * 100 : 0} aria-label={`${label} progress`} />
      {[false, true].map(done => {
        const group = rows.filter(row => Boolean(row.doneAt) === done)
        if (group.length === 0) return null
        const heading = done ? words.done : words.open
        return (
          <div key={heading}>
            <h4>{heading}</h4>
            <ul>
              {group.map(row => (
                <li key={row.key}>
                  <label>
                    <Checkbox checked={done} onChange={() => onToggle(row)} inputProps={{ "aria-label": `${row.name} $${row.amount}` }} />
                    <span>
                      {row.name}{row.doneAt && <small>{new Date(row.doneAt).toLocaleDateString()}</small>}
                      {row.note && <em>{row.note}</em>}
                    </span>
                    <span>${row.amount}</span>
                  </label>
                  {extra?.(row)}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </>
  )
}

// One thing at a time: pick it from the row of chips, then tick people off. Finished ones are tucked away.
export default function Checklist ({ heading, addLabel, onAdd, emptyText, items, words, onToggle, menu, actions }: ChecklistProps) {
  const [picked, setPicked] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const item = items.find(x => x.id === picked) ?? items.find(x => openCount(x) > 0) ?? items[0]
  const past = items.filter(x => openCount(x) === 0)
  // The one being looked at keeps its chip when its last box is ticked
  const chips = items.filter(x => showPast || openCount(x) > 0 || x.id === item?.id)

  return (
    <section className="manageCard checklist" aria-label={heading}>
      <div className="checklistHeading">
        <h3>{heading}</h3>
        <Button size="small" variant="outlined" startIcon={<Add />} onClick={onAdd}>{addLabel}</Button>
      </div>
      {!item ? <i>{emptyText}</i> : (
        <>
          <div className="checklistChips">
            {chips.map(x => (
              <Chip
                key={x.id}
                color={x.id === item.id ? "primary" : "default"}
                variant={x.id === item.id ? "filled" : "outlined"}
                label={openCount(x) > 0 ? `${x.label} · ${openCount(x)}` : `${x.label} ✓`}
                aria-pressed={x.id === item.id}
                onClick={() => setPicked(x.id)}
              />
            ))}
            {past.some(x => x.id !== item.id) && <Button size="small" onClick={() => setShowPast(!showPast)}>{showPast ? "Hide past" : "Show past"}</Button>}
          </div>
          <div className="checklistHeading">
            <strong>{item.title}</strong>
            <IconButton size="small" aria-label={`more options for ${item.title}`} onClick={(e) => setAnchor(e.currentTarget)}><MoreHoriz /></IconButton>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
              {menu(item).map(option => <MenuItem key={option.label} onClick={() => { setAnchor(null); option.run() }}>{option.label}</MenuItem>)}
            </Menu>
          </div>
          {/* Stays on this one even if ticking it was the last */}
          <CheckRows label={item.title} rows={item.rows} words={words} onToggle={row => { setPicked(item.id); onToggle(item, row) }} />
          {actions && <div className="manageActions">{actions(item)}</div>}
        </>
      )}
    </section>
  )
}
