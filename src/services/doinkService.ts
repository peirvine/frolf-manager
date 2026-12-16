import { getDoinkFundPlayers, getLeagueMembers } from '../firebase'
import type { CardPlayer } from '../types'

export interface RoundDoinkClaim {
  // Saved on the card: { uDiscName: doinks }
  doinks: Record<string, number>
  // Taken off the doink fund once the card is saved: { doink player key: doinks }
  taken: Record<string, number>
}

// The doinks waiting for the players on a card. Doink fund players are matched to card names through their account.
// Fund players with none are listed with 0, so the round still counts towards their average.
export const claimRoundDoinks = async (league: string, players: CardPlayer[]): Promise<RoundDoinkClaim> => {
  const [fund, members] = await Promise.all([getDoinkFundPlayers(league), getLeagueMembers(league)])
  const onCard = new Set(players.map(player => player.player))
  const names = new Map((Array.isArray(members) ? members : []).map(member => [member.id, member.uDiscDisplayName]))
  const claim: RoundDoinkClaim = { doinks: {}, taken: {} }
  for (const [key, player] of Object.entries(fund || {})) {
    const name = player && names.get(player.uid)
    if (!name || !onCard.has(name)) continue
    const count = Math.max(0, Number(player.roundDoinks) || 0)
    claim.doinks[name] = (claim.doinks[name] || 0) + count
    if (count > 0) claim.taken[key] = count
  }
  return claim
}
