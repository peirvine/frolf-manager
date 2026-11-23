import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { useLive, type LiveSnapshot } from './liveStore'
import { isMember } from '../services/members'
import type { AppUser, LeagueInfo, LeagueMember, LeagueNames, UserLeagueEntry, UserRecord } from '../types'

// Everything the pages need to know about who is signed in and which league they're looking at, kept up to date
// from the database. Pages read it from here instead of each asking the database (and each showing their own
// league picker). The league is chosen on the home page. Which one shows first: the one picked this visit, then their
// favorite league, then the one they used last time.
const ACTIVE_STATUSES = ["Member", "Admin"]

export type LeagueStatus = 'signedOut' | 'loading' | 'noLeague' | 'pending' | 'suspended' | 'ready'

export interface LeagueContextValue {
  user: AppUser | null | undefined
  userData: UserRecord | null
  leagueNames: LeagueNames
  activeLeagues: UserLeagueEntry[]
  leagueId: string | null
  favoriteLeague: string | null
  leagueName: string
  selectLeague: (id: string) => void
  isSiteAdmin: boolean
  isLeagueAdmin: boolean
  settings: LeagueInfo | null
  season: string | number | undefined
  members: LeagueMember[]
  status: LeagueStatus
}

const LeagueContext = createContext<LeagueContextValue | null>(null)

const storageKey = (user: AppUser) => `dgm.league.${user.uid}`
const readSaved = (user: AppUser | null | undefined): string | null => {
  try { return user ? window.localStorage.getItem(storageKey(user)) : null } catch { return null }
}
const writeSaved = (user: AppUser, league: string) => {
  try { window.localStorage.setItem(storageKey(user), league) } catch { /* the choice just isn't remembered */ }
}

export const userPath = (user: AppUser) => `users/${user.displayName} ${user.uid}`

export interface LeagueProviderProps {
  user: AppUser | null | undefined
  children: ReactNode
}

export function LeagueProvider ({ user, children }: LeagueProviderProps) {
  const userSnap: LiveSnapshot<UserRecord> = useLive<UserRecord>(user ? userPath(user) : null)
  const namesSnap = useLive<LeagueNames>(user ? 'leagueIndex' : null)
  // Set when they pick a league this visit; until then the one saved from last time is used
  const [picked, setPicked] = useState<string | null>(null)
  const favorite = userSnap.value?.favoriteLeague
  const chosen = picked || favorite || readSaved(user)

  const userData = userSnap.value
  const memberships = useMemo(
    () => {
      const leagues = userData?.leagues
      return Array.isArray(leagues) ? leagues.filter(x => x?.id) : []
    },
    [userData]
  )
  const activeLeagues = useMemo(() => memberships.filter(x => ACTIVE_STATUSES.includes(x.membershipStatus)), [memberships])

  // The saved choice only counts while it's still a league the person can use
  const leagueId = activeLeagues.find(x => x.id === chosen)?.id
    || activeLeagues.find(x => x.id === readSaved(user))?.id
    || activeLeagues[0]?.id
    || null

  const settingsSnap = useLive<LeagueInfo>(leagueId ? `${leagueId}/info` : null)
  const membersSnap = useLive<Record<string, LeagueMember | null> | LeagueMember[]>(leagueId ? `${leagueId}/players` : null)

  const selectLeague = (id: string) => {
    if (!user || !activeLeagues.some(x => x.id === id)) return
    setPicked(id)
    writeSaved(user, id)
  }

  const members = useMemo(() => Object.values(membersSnap.value || {}).filter(isMember), [membersSnap.value])
  const settings = settingsSnap.value
  const leagueNames = namesSnap.value || {}

  // 'signedOut' | 'loading' | 'noLeague' | 'pending' | 'suspended' | 'ready'
  let status: LeagueStatus = 'ready'
  if (!user) status = 'signedOut'
  else if (!userSnap.loaded || !namesSnap.loaded) status = 'loading'
  else if (!leagueId) status = memberships.some(x => x.membershipStatus === "Pending") ? 'pending' : 'noLeague'
  else if (!settingsSnap.loaded || !membersSnap.loaded) status = 'loading'
  else if (settings?.suspended) status = 'suspended'

  const value = useMemo((): LeagueContextValue => ({
    user,
    userData,
    leagueNames,
    activeLeagues,
    leagueId,
    favoriteLeague: favorite || null,
    leagueName: leagueId ? leagueNames[leagueId] || leagueId : "",
    selectLeague,
    isSiteAdmin: userData?.siteAdmin === true,
    isLeagueAdmin: activeLeagues.find(x => x.id === leagueId)?.membershipStatus === "Admin",
    settings,
    season: settings?.currentSeason,
    members,
    status,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [user, userData, namesSnap.value, activeLeagues, leagueId, settings, members, status])

  return <LeagueContext.Provider value={value}>{children}</LeagueContext.Provider>
}

export const useLeague = (): LeagueContextValue => {
  const value = useContext(LeagueContext)
  if (!value) throw new Error("useLeague must be used inside a LeagueProvider")
  return value
}

// Live data for the signed-in person's current league: `${league}/${subPath}`, or `${league}/${subPath}/${season}`
// for data kept per season. Nothing is read until a league (and season) is known.
export const useLeagueData = <T = unknown>(subPath: string, { perSeason = false }: { perSeason?: boolean } = {}): LiveSnapshot<T> => {
  const { leagueId, season } = useLeague()
  const path = leagueId && (!perSeason || season) ? `${leagueId}/${subPath}${perSeason ? `/${season}` : ""}` : null
  return useLive<T>(path)
}
