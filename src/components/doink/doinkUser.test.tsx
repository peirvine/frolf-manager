import { render, screen, fireEvent } from '@testing-library/react'
import DoinkUser from './doinkUser'
import { updateDoinkBalanceV3 } from '../../firebase'

jest.mock('../../firebase', () => ({ updateDoinkBalanceV3: jest.fn(), logDoinkEvent: jest.fn() }))

beforeEach(() => jest.mocked(updateDoinkBalanceV3).mockResolvedValue({ code: "success", message: "" }))

const show = (roundDoinks?: number) => render(
  <ul><DoinkUser player={{ uid: "uid0", name: "Alice", doinks: 3, roundDoinks }} playerKey="a" league="maftb" maxDoink={50} user="uid0" /></ul>
)
const press = async (label: string) => {
  fireEvent.click(screen.getByRole("button", { name: label }))
  // Lets the save finish before the test moves on
  await screen.findByText("Doink Updated")
}

test("shows how many are ready for the next round", () => {
  show(2)
  expect(screen.getByText("2 ready for the next round")).toBeInTheDocument()
})

test("adding a doink counts it towards the next round too", async () => {
  show()
  await press("add a doink for Alice")
  expect(updateDoinkBalanceV3).toHaveBeenCalledWith("maftb", "a", 4, 1)
})

test("removing one takes it off the next round only if one is waiting", async () => {
  const { unmount } = show(1)
  await press("remove a doink from Alice")
  expect(updateDoinkBalanceV3).toHaveBeenLastCalledWith("maftb", "a", 2, -1)
  unmount()

  show(0)
  await press("remove a doink from Alice")
  expect(updateDoinkBalanceV3).toHaveBeenLastCalledWith("maftb", "a", 2, 0)
})
