/* eslint-disable testing-library/no-node-access -- the stat tiles have no role to find them by */
import { render, screen } from '@testing-library/react'
import SeasonStats from './seasonStats'

test("shows the round doink stats saved with a season", () => {
  render(<SeasonStats
    mostDoinksInRound={[{ player: "Alice", count: 4, course: "Hyland", date: "2026-05-01 1800" }]}
    mostDoinksPerRound={[{ player: "Bob", average: 1.5, rounds: 2 }]}
    fewestDoinksPerRound={[{ player: "Cara", average: 0, rounds: 1 }]}
  />)
  expect(screen.getByText("Most Doinks in a Round").parentElement).toHaveTextContent("Alice 4 at Hyland")
  expect(screen.getByText("Most Doinks per Round").parentElement).toHaveTextContent("Bob 1.50 avg")
  expect(screen.getByText("Fewest Doinks per Round").parentElement).toHaveTextContent("Cara 0.00 avg")
})

test("leaves them out for seasons saved before they were tracked", () => {
  render(<SeasonStats numberOfRounds={3} />)
  expect(screen.queryByText(/Doinks/)).not.toBeInTheDocument()
})
