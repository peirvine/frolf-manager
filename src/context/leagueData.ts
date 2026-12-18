import { useEffect, useMemo, useRef, useState } from 'react'
import { useLive } from './liveStore'
import { useLeague, useLeagueData } from './leagueContext'
import { loadHandicaps } from '../services/handicapStore'
import { fromStored, type BuiltHandicaps } from '../services/handicapService'
import { leagueHasHats, acesFromCards, acesFromIndex, type AceIndex } from '../services/statsUtils'
import { planOf, leagueHasFeature, type Feature, type PlanId } from '../services/plans'
import { buildAcesIndex, type StoredHandicaps } from '../firebase'
import type { Ace, DoinkExpense, DoinkPlayer, EloGraphEntry, EloHistories, EloMap, EloTrackingRecord, LeagueInfo, ScorecardMap, ScorecardsBySeason } from '../types'

// Live league data for the pages. Each one is downloaded the first time a page asks for it and kept current after
// that (see liveStore), so switching pages doesn't read it again. All of them use the league chosen on the home page.

export interface Scorecards {
  bySeason: ScorecardsBySeason
  current: ScorecardMap
  loaded: boolean
}

// Every season's scorecards: { season: { key: card } }, and the current season's on its own
export const useScorecards = (): Scorecards => {
  const { season } = useLeague()
  const { value, loaded } = useLeagueData<ScorecardsBySeason>('scorecards')
  return useMemo(() => ({ bySeason: value || {}, current: (season !== undefined && value?.[season]) || {}, loaded }), [value, season, loaded])
}

// One person's aces, newest first, read from the small list the league keeps of them. A league saved before that list
// existed is read from its scorecards once, and the list is saved for next time.
export const useAces = (name: string | null | undefined): Ace[] => {
  const { leagueId } = useLeague()
  const indexed = useLeagueData<boolean>('acesIndexed')
  const index = useLeagueData<AceIndex>('aces')
  const needsBuild = indexed.loaded && indexed.value !== true
  const cards = useLive<ScorecardsBySeason>(needsBuild && leagueId ? `${leagueId}/scorecards` : null)
  const building = useRef(false)

  useEffect(() => {
    if (!needsBuild || !leagueId || !cards.loaded || building.current) return
    building.current = true
    buildAcesIndex(leagueId, cards.value)
  }, [needsBuild, leagueId, cards.loaded, cards.value])
  useEffect(() => { building.current = false }, [leagueId])

  return useMemo(() => {
    if (!name) return []
    if (indexed.value === true) return acesFromIndex(index.value, name)
    return acesFromCards(cards.value, name)
  }, [name, indexed.value, index.value, cards.value])
}

export const useCurrentElo = () => useLeagueData<EloMap>('currentElo', { perSeason: true })
export const useEloDeltas = () => useLeagueData<EloMap>('eloDelta', { perSeason: true })
export const useEloGraph = () => useLeagueData<Record<string, EloGraphEntry>>('eloGraphData', { perSeason: true })
export const usePlayerEloHistory = () => useLeagueData<EloHistories>('playerEloHistory', { perSeason: true })
export const useEloTracking = () => useLeagueData<Record<string, EloTrackingRecord>>('eloTracking', { perSeason: true })

// { uDiscName: count }; only MAFTB keeps hats
export const useHatCounts = () => {
  const { leagueId } = useLeague()
  const features = useFeatures()
  return useLive<Record<string, number>>(leagueId && leagueHasHats(leagueId) && features.has("hats") ? `${leagueId}/hatCount` : null)
}

export interface DoinkFund {
  players: Record<string, DoinkPlayer>
  expenses: Record<string, DoinkExpense>
  maxDoink: number | string
  loaded: boolean
}

// The league's doink fund, or nothing for leagues that don't run one
export const useDoinkFund = (): DoinkFund => {
  const { leagueId, settings } = useLeague()
  const features = useFeatures()
  const base = leagueId && settings?.doinkFund && features.has("doinkFund") ? `${leagueId}/doinkfund` : null
  const players = useLive<Record<string, DoinkPlayer>>(base && `${base}/players`)
  const expenses = useLive<Record<string, DoinkExpense>>(base && `${base}/expenses`)
  const maxDoink = useLive<number | string>(base && `${base}/maxDoink`)
  return useMemo(() => ({
    players: players.value || {},
    expenses: expenses.value || {},
    maxDoink: maxDoink.value ?? 50,
    loaded: players.loaded && expenses.loaded && maxDoink.loaded,
  }), [players, expenses, maxDoink])
}

// Handicaps for the league, or null while loading or if the league hasn't turned them on. They're saved in the
// database whenever a card changes; if none are saved yet (or they're from an older formula) they're worked out
// once here and saved for next time.
export const useHandicaps = (): BuiltHandicaps | null => {
  const { leagueId, settings } = useLeague()
  const features = useFeatures()
  const enabled = Boolean(leagueId && settings?.handicaps && features.has("handicaps"))
  const stored = useLive<StoredHandicaps>(enabled ? `${leagueId}/handicaps` : null)
  const [rebuilt, setRebuilt] = useState<Record<string, BuiltHandicaps | null>>({})
  const requested = useRef(new Set<string>())

  const saved = stored.loaded ? fromStored(stored.value) : null
  const needsRebuild = enabled && stored.loaded && !saved
  useEffect(() => {
    if (!needsRebuild || !leagueId || requested.current.has(leagueId)) return
    requested.current.add(leagueId)
    loadHandicaps(leagueId).then(handicaps => setRebuilt(previous => ({ ...previous, [leagueId]: handicaps })))
  }, [needsRebuild, leagueId])

  if (!enabled || !leagueId) return null
  return saved || rebuilt[leagueId] || null
}

export interface Features {
  billingEnabled: boolean
  plan: PlanId
  has: (feature: Feature) => boolean
}

// What a league's plan includes (the current league unless `leagueId` is given): has("pastSeasons"), ... Everything is
// included while site billing is off, can't be read, or hasn't loaded yet, so billing only matters once it has been
// turned on in site settings.
export const useFeatures = (leagueId?: string | null): Features => {
  const { leagueId: currentLeague } = useLeague()
  const id = leagueId || currentLeague
  const billing = useLive<boolean>('siteSettings/billingEnabled')
  const planSnap = useLive<string>(id ? `${id}/info/plan` : null)
  const billingEnabled = billing.value === true
  const ready = billing.loaded && planSnap.loaded
  return useMemo(() => ({
    billingEnabled,
    plan: planOf({ plan: planSnap.value }),
    has: (feature: Feature) => !ready || leagueHasFeature({ plan: planSnap.value }, feature, billingEnabled),
  }), [planSnap.value, billingEnabled, ready])
}

// The current league's settings with the options its plan doesn't include switched off, for pages that show them
export const useGatedSettings = (): LeagueInfo | null => {
  const { settings } = useLeague()
  const features = useFeatures()
  return useMemo(() => settings && ({
    ...settings,
    doinkFund: Boolean(settings.doinkFund) && features.has("doinkFund"),
    handicaps: Boolean(settings.handicaps) && features.has("handicaps"),
  }), [settings, features])
}

// Whether site billing has been turned on in site settings. Off (or unreadable) means nothing about plans is shown.
export const useBillingEnabled = (): boolean => useLive<boolean>('siteSettings/billingEnabled').value === true
