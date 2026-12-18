import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AceAwards } from './aceAward'

const aces = [
  { player: "Alice", course: "Bryant", hole: "2", date: "2026-06-01 1800", season: "Season 2", card: "card a" },
  { player: "Alice", course: "Elm Creek", hole: "9", date: "2026-05-01 1800" },
]

const show = (props = {}) => render(<MemoryRouter><AceAwards aces={aces} {...props} /></MemoryRouter>)

test("shows the day of each round when asked", () => {
  show({ showDates: true })
  expect(screen.getByText(new Date(2026, 5, 1).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }))).toBeInTheDocument()
})

test("has no dates unless asked", () => {
  show()
  expect(screen.queryByText(/2026/)).not.toBeInTheDocument()
})

test("links an ace to its round only when there is somewhere to go", () => {
  show({ linkFor: (ace: { card?: string }) => ace.card ? `/scorecards?round=${ace.card}` : undefined })
  expect(screen.getAllByRole("link")).toHaveLength(1)
  expect(screen.getByRole("link")).toHaveAttribute("href", "/scorecards?round=card a")
})
