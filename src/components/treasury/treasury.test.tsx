import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Treasury from './treasury'
import ReminderNotice from './reminderNotice'
import { shareImage } from '../../services/shareImage'
import * as db from '../../services/testUtils/fakeFirebase'
import { leagueData } from '../../services/testUtils/fixtures'
import { useLeague } from '../../context/leagueContext'
import { useFeatures } from '../../context/leagueData'
import { closeAllLive } from '../../context/liveStore'
import type { Credit, Fee, UserLeagueEntry, DoinkPayment } from '../../types'

jest.mock('../../services/shareImage', () => ({ shareImage: jest.fn(() => Promise.resolve()) }))
jest.mock('../../firebase', () => require('../../services/testUtils/fakeFirebase'))
jest.mock('../../context/leagueContext', () => ({ useLeague: jest.fn() }))
jest.mock('../../context/leagueData', () => ({ useFeatures: jest.fn() }))

const signIn = (entry: Partial<UserLeagueEntry>) => {
  jest.mocked(useLeague).mockReturnValue({ userData: { uid: "uid0", leagues: [{ id: "maftb", membershipStatus: "Member", ...entry }] }, isSiteAdmin: false } as unknown as ReturnType<typeof useLeague>)
}
const show = () => render(
  <MemoryRouter initialEntries={[{ pathname: "/", state: { leagueId: "maftb", leagueName: "MAFTB" } }]}><Treasury /></MemoryRouter>
)
const fees = () => Object.values(db.read<Record<string, Fee> | undefined>("maftb/treasury/fees") || {})
const payments = () => Object.values(db.read<Record<string, DoinkPayment> | undefined>("maftb/doinkfund/payments") || {})

beforeEach(() => {
  closeAllLive()
  jest.mocked(useFeatures).mockReturnValue({ billingEnabled: false, plan: "free", has: () => true })
  const data = leagueData("maftb", ["Alice", "Bob"], { doinkFund: true })
  data.maftb.players.forEach(player => { player.membershipStatus = "Member" })
  data.maftb.doinkfund = { players: { a: { uid: "uid1", name: "Bob Google", doinks: 8 } }, maxDoink: 50 }
  db.reset(data)
  signIn({ isTreasurer: true })
})

test("is only shown to treasurers and admins", () => {
  signIn({})
  show()
  expect(screen.queryByText("MAFTB Treasury")).not.toBeInTheDocument()
})

test("is locked, with no reminders, on a plan without it", async () => {
  jest.mocked(useFeatures).mockReturnValue({ billingEnabled: true, plan: "free", has: () => false })
  show()
  expect(await screen.findByText(/The treasury is part of the Plus plan/)).toBeInTheDocument()
  expect(screen.queryByRole("tab")).not.toBeInTheDocument()

  db.write("maftb/treasury/fees/f1", { name: "Dues", amount: 20, season: "Season 1", createdAt: "2026-05-01", members: { uid0: { assigned: true } } })
  db.write("maftb/treasury/reminders/uid0", "2026-06-01")
  jest.mocked(useLeague).mockReturnValue({ user: { uid: "uid0" }, activeLeagues: [{ id: "maftb" }], leagueNames: { maftb: "MAFTB" } } as unknown as ReturnType<typeof useLeague>)
  render(<ReminderNotice />)
  expect(screen.queryByText(/Reminder from MAFTB/)).not.toBeInTheDocument()
})

test("charges the picked players and tracks who has paid", async () => {
  show()
  fireEvent.click(screen.getByRole("tab", { name: "dues & fees" }))
  fireEvent.click(await screen.findByRole("button", { name: "New Charge" }))
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Tournament entry" } })
  fireEvent.change(screen.getByLabelText("Amount per player"), { target: { value: "15" } })
  fireEvent.click(await screen.findByRole("checkbox", { name: "Alice Google" }))
  fireEvent.click(screen.getByRole("button", { name: "Add Charge" }))
  await waitFor(() => expect(fees()).toHaveLength(1))
  expect(fees()[0]).toMatchObject({ name: "Tournament entry", amount: 15, season: "Season 1", members: { uid1: { assigned: true } } })
  expect(Object.keys(fees()[0].members ?? {})).toEqual(["uid1"])

  const box = () => screen.getByRole("checkbox", { name: "Bob Google $15" })
  const charges = await screen.findByRole("region", { name: "Charges" })
  await within(charges).findByText("$0 of $15 collected")
  fireEvent.click(box())
  expect(await within(charges).findByText("$15 of $15 collected")).toBeInTheDocument()
  expect(box()).toBeChecked()
  expect(fees()[0].members?.uid1.paidAt).toBeDefined()
  fireEvent.click(box())
  expect(await within(charges).findByText("$0 of $15 collected")).toBeInTheDocument()
  expect(fees()[0].members?.uid1.paidAt).toBeUndefined()

  fireEvent.click(within(charges).getByRole("button", { name: "Remind Unpaid" }))
  await waitFor(() => expect(Object.keys(db.read<Record<string, string> | undefined>("maftb/treasury/reminders") || {})).toEqual(["uid1"]))

  // Someone left off can be added, then removed again
  fireEvent.click(screen.getByRole("button", { name: "more options for Tournament entry" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Add or remove players" }))
  fireEvent.mouseDown(within(await screen.findByRole("dialog")).getByRole("button", { name: /Add a player/ }))
  fireEvent.click(await screen.findByRole("option", { name: "Alice Google" }))
  fireEvent.click(await screen.findByRole("button", { name: "remove Alice Google from this charge" }))
  await waitFor(() => expect(Object.keys(fees()[0].members ?? {})).toEqual(["uid1"]))
})

test("refuses a charge with no amount", async () => {
  show()
  fireEvent.click(screen.getByRole("tab", { name: "dues & fees" }))
  fireEvent.click(await screen.findByRole("button", { name: "New Charge" }))
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Dues" } })
  fireEvent.click(screen.getByRole("button", { name: "Add Charge" }))
  expect(await screen.findByText("Enter a name, an amount above $0 and at least one player")).toBeInTheDocument()
  expect(fees()).toEqual([])
})

test("one button charges everyone what they owe, on one dated charge", async () => {
  db.write("maftb/doinkfund/players/b", { uid: "uid0", name: "Alice Google", doinks: 3 })
  show()
  fireEvent.click(screen.getByRole("tab", { name: "collect doinks" }))
  const collect = await screen.findByRole("button", { name: "Collect Doinks" })
  await waitFor(() => expect(screen.getByRole("list", { name: "Not charged yet" })).toHaveTextContent("Alice GoogleOwes $3 · Paid $0$3"))
  fireEvent.click(collect)
  fireEvent.click(collect)
  const unpaid = await screen.findByRole("list", { name: "Charged, unpaid" })
  await waitFor(() => expect(unpaid).toHaveTextContent("Bob GoogleOwes $8 · Paid $0$8"))
  expect(unpaid).toHaveTextContent("Alice GoogleOwes $3 · Paid $0$3")
  expect(collect).toBeDisabled()
  expect(payments()).toEqual([])

  const name = `Doink Collection on ${new Date().toLocaleDateString()}`
  expect(fees()).toHaveLength(1)
  expect(fees()[0]).toMatchObject({ name, season: "Season 1", members: { uid0: { amount: 3 }, uid1: { amount: 8 } } })

  // Paid from dues & fees like any other charge
  fireEvent.click(screen.getByRole("tab", { name: "dues & fees" }))
  const charges = await screen.findByRole("region", { name: "Charges" })
  expect(within(charges).getByText(name)).toBeInTheDocument()
  fireEvent.click(within(charges).getByRole("checkbox", { name: "Bob Google $8" }))
  expect(await within(charges).findByText("$8 of $11 collected")).toBeInTheDocument()
})

test("the summary shows what each player owes, is owed and the net", async () => {
  db.write("maftb/treasury/fees/f1", { name: "Dues", amount: 20, season: "Season 1", createdAt: "2026-05-01", members: { uid0: { assigned: true, paidAt: "2026-05-02" }, uid1: { assigned: true } } })
  db.write("maftb/treasury/credits/c1", { player: "uid0", name: "Winnings", amount: 30, season: "Season 1", createdAt: "2026-05-03" })
  db.write("maftb/treasury/credits/c2", { player: "uid1", name: "Discs", amount: 10, season: "Season 1", createdAt: "2026-05-03" })
  db.write("maftb/doinkfund/payments/p1", { player: "a", amount: 3, paidAt: "2026-06-01" })
  show()

  const bob = await screen.findByRole("row", { name: /Bob Google/ })
  await waitFor(() => expect(bob).toHaveTextContent("Bob Google$20$10Pays $10"))
  expect(screen.getByRole("row", { name: /Alice Google/ })).toHaveTextContent("Alice Google$0$30Gets $30")

  fireEvent.click(screen.getByRole("button", { name: "Bob Google" }))
  const details = await screen.findByRole("dialog")
  expect(details).toHaveTextContent("Dues Season 1$20 unpaid")
  expect(details).toHaveTextContent("$8 $5 not charged yet")
  expect(details).toHaveTextContent("Discs Season 1$10 not paid out")
  expect(within(details).getAllByRole("button").map(button => button.textContent)).toEqual(["Share Invoice", "Send Reminder", "Close"])
  fireEvent.click(within(details).getByRole("button", { name: "Share Invoice" }))
  expect(shareImage).toHaveBeenLastCalledWith(expect.anything(), "MAFTB-invoice-Bob-Google.png")
  fireEvent.click(within(details).getByRole("button", { name: "Close" }))
  fireEvent.click(await screen.findByRole("button", { name: "Share Overview" }))
  expect(shareImage).toHaveBeenLastCalledWith(expect.anything(), "MAFTB-treasury.png")
})

test("records money owed to a player and marks it paid out", async () => {
  show()
  fireEvent.click(screen.getByRole("tab", { name: "dues & fees" }))
  const section = await screen.findByRole("region", { name: "Money Owed to Players" })
  fireEvent.click(within(section).getByRole("button", { name: "Add Amount" }))
  const form = await screen.findByRole("dialog")
  fireEvent.mouseDown(within(form).getByRole("button", { name: /Player/ }))
  fireEvent.click(await screen.findByRole("option", { name: "Alice Google" }))
  fireEvent.change(within(form).getByLabelText("What it's for"), { target: { value: "Winnings" } })
  fireEvent.change(within(form).getByLabelText("Amount owed"), { target: { value: "25" } })
  fireEvent.click(within(form).getByRole("button", { name: "Add Amount Owed" }))

  fireEvent.click(await screen.findByRole("checkbox", { name: "Alice Google $25" }))
  expect(await screen.findByText("$25 of $25 paid out")).toBeInTheDocument()
  const [credit] = Object.values(db.read<Record<string, Credit>>("maftb/treasury/credits"))
  expect(credit).toMatchObject({ player: "uid0", name: "Winnings", amount: 25 })
  expect(credit.paidAt).toBeDefined()
})

test("reminds only people with unpaid charges, not uncollected doinks", async () => {
  db.write("maftb/treasury/fees/f1", { name: "Dues", amount: 20, season: "Season 1", createdAt: "2026-05-01", members: { uid0: { assigned: true } } })
  show()
  const remind = await screen.findByRole("button", { name: "Remind Everyone With Unpaid Charges" })
  await waitFor(() => expect(remind).toBeEnabled())
  // Bob has doinks due but no charge
  fireEvent.click(remind)
  await waitFor(() => expect(Object.keys(db.read<Record<string, string> | undefined>("maftb/treasury/reminders") || {})).toEqual(["uid0"]))
})

test("a reminded player sees a note until they dismiss it", async () => {
  db.write("maftb/treasury/fees/f1", { name: "Dues", amount: 20, season: "Season 1", createdAt: "2026-05-01", members: { uid0: { assigned: true } } })
  db.write("maftb/treasury/reminders/uid0", "2026-06-01")
  jest.mocked(useLeague).mockReturnValue({ user: { uid: "uid0" }, activeLeagues: [{ id: "maftb" }], leagueNames: { maftb: "MAFTB" } } as unknown as ReturnType<typeof useLeague>)
  render(<ReminderNotice />)
  expect(await screen.findByText("Reminder from MAFTB: you owe $20 (Dues).")).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "dismiss MAFTB reminder" }))
  await waitFor(() => expect(screen.queryByText(/Reminder from MAFTB/)).not.toBeInTheDocument())
})

test("asks in the site's own dialog, and does nothing when cancelled", async () => {
  db.write("maftb/treasury/fees/f1", { name: "Dues", amount: 20, season: "Season 1", createdAt: "2026-05-01", members: { uid1: { assigned: true } } })
  show()
  fireEvent.click(screen.getByRole("tab", { name: "dues & fees" }))
  const markAll = await screen.findByRole("button", { name: "Mark All Paid" })

  fireEvent.click(markAll)
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  expect(fees()[0].members?.uid1.paidAt).toBeUndefined()

  fireEvent.click(markAll)
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Mark Paid" }))
  await waitFor(() => expect(fees()[0].members?.uid1.paidAt).toBeDefined())
})
