import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import LeaguePlayersManager from './leaguePlayersManager'
import { setMemberStatus } from '../../firebase'

beforeEach(() => { jest.mocked(setMemberStatus).mockResolvedValue({ code: 'success', message: '' }) })

jest.mock('../../firebase', () => ({
  getLeagueMembers: () => Promise.resolve([
    { id: "u1", name: "Zed Member", membershipStatus: "Member" },
    { id: "u2", name: "Cat Treasurer", membershipStatus: "Member", isTreasurer: true },
    { id: "u3", name: "Bob Admin", membershipStatus: "Admin" },
    { id: "u4", name: "Amy Admin", membershipStatus: "Admin", isTreasurer: true },
    { id: "u5", name: "Pat Pending", membershipStatus: "Pending" },
  ]),
  listUsers: () => Promise.resolve({ code: "success", data: [{ uid: "u9", name: "New Person", email: "new@example.com" }] }),
  setMemberStatus: jest.fn(),
  updateMember: () => Promise.resolve({ code: 'success', message: '' }),
  syncLeagueNames: jest.fn(),
}))

const names = () => screen.getAllByText(/^\w+ (Admin|Member|Treasurer|Pending)$/).map(el => el.textContent)

test("lists admins first, then other roles, then players with no role", async () => {
  render(<LeaguePlayersManager league="lg" />)
  await screen.findByText("Zed Member")
  expect(names()).toEqual(["Pat Pending", "Amy Admin", "Bob Admin", "Cat Treasurer", "Zed Member"])
})

test("makes a member treasurer from the edit dialog", async () => {
  render(<LeaguePlayersManager league="lg" />)
  await screen.findByText("Zed Member")
  fireEvent.click(screen.getByRole("button", { name: "Edit Zed Member" }))
  fireEvent.click(await screen.findByRole("checkbox", { name: "Treasurer" }))
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(setMemberStatus).toHaveBeenCalledWith("lg", "u1", "makeTreasurer"))
})

test("approves a pending request", async () => {
  render(<LeaguePlayersManager league="lg" />)
  await screen.findByText("Pat Pending")
  fireEvent.click(screen.getByRole("button", { name: "Approve" }))
  await waitFor(() => expect(setMemberStatus).toHaveBeenCalledWith("lg", "u5", "approve"))
})
