/* eslint-disable testing-library/no-node-access -- the stat tiles have no role to find them by */
import { render, screen } from '@testing-library/react'
import DoinkStats from './doinkStats'
import { storedCard } from '../../services/testUtils/fixtures'

jest.mock('../../firebase', () => require('../../services/testUtils/fakeFirebase'))

const tile = (label: string) => screen.getByText(label).parentElement

test("shows the season totals and round stats", () => {
  render(<DoinkStats
    players={{ a: { uid: "uid0", name: "Alice", doinks: 3 }, b: { uid: "uid1", name: "Bob", doinks: "1" } }}
    scorecards={{ x: storedCard({ course: "Hyland", scores: { Alice: 0, Bob: 0 } }, { doinks: { Alice: 1, Bob: 0 } }) }}
  />)
  expect(tile("Most Doinks")).toHaveTextContent("Alice3 doinks")
  expect(tile("Fewest Doinks")).toHaveTextContent("Bob1 doink")
  expect(tile("Most in a Round")).toHaveTextContent("Alice1 doink at Hyland")
  expect(tile("Most per Round")).toHaveTextContent("Alice1.00 avg")
  expect(tile("Fewest per Round")).toHaveTextContent("Bob0.00 avg")
})

test("shows a dash for stats with nothing to count yet", () => {
  render(<DoinkStats players={{}} scorecards={{}} />)
  expect(screen.getAllByText("–")).toHaveLength(5)
})
