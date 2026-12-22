import { useCallback, useSyncExternalStore } from 'react'
import { listenToPath } from '../firebase'

// One live copy of each database path, shared by every component that uses it. A path is downloaded the first time
// something asks for it, then only the changes that follow are sent, so the data is always current and visiting
// another page doesn't read it again. A path nobody is using any more keeps listening for a few minutes (so
// going back to a page is instant) and is then dropped.
const KEEP_ALIVE_MS = 5 * 60 * 1000
// A season rebuild writes many records in a row; screens are updated once per burst instead of once per write
const BURST_MS = 250

// What a path holds right now. `value` is null while loading and when there's nothing at the path; callers know the
// shape a path has and read it as such.
export interface LiveSnapshot<T = unknown> {
  value: T | null
  loaded: boolean
  error: boolean
}

export const NOT_LOADED: LiveSnapshot<never> = Object.freeze({ value: null, loaded: false, error: false })

interface Entry {
  snapshot: LiveSnapshot
  latest: LiveSnapshot
  subscribers: Set<() => void>
  stop: (() => void) | null
  dropTimer: ReturnType<typeof setTimeout> | null
  burstTimer: ReturnType<typeof setTimeout> | null
}

const entries = new Map<string, Entry>()

const publish = (entry: Entry, snapshot: LiveSnapshot) => {
  entry.snapshot = snapshot
  entry.subscribers.forEach(notify => notify())
}

const receive = (entry: Entry, value: unknown) => {
  entry.latest = { value, loaded: true, error: false }
  if (!entry.snapshot.loaded) return publish(entry, entry.latest)
  if (entry.burstTimer) return
  entry.burstTimer = setTimeout(() => {
    entry.burstTimer = null
    publish(entry, entry.latest)
  }, BURST_MS)
}

// The database ends a listener it refuses, and never restarts it. Signing out does that to every private path.
const fail = (entry: Entry) => {
  if (entry.burstTimer) clearTimeout(entry.burstTimer)
  entry.burstTimer = null
  publish(entry, { value: null, loaded: true, error: true })
}

const open = (path: string): Entry => {
  const entry: Entry = { snapshot: NOT_LOADED, latest: NOT_LOADED, subscribers: new Set(), stop: null, dropTimer: null, burstTimer: null }
  entry.stop = listenToPath(path, value => receive(entry, value), () => fail(entry))
  entries.set(path, entry)
  return entry
}

const close = (path: string) => {
  const entry = entries.get(path)
  if (!entry) return
  if (entry.burstTimer) clearTimeout(entry.burstTimer)
  if (entry.dropTimer) clearTimeout(entry.dropTimer)
  entry.stop && entry.stop()
  entries.delete(path)
}

const subscribeTo = (path: string, notify: () => void) => {
  let existing = entries.get(path)
  // A refused listener is dead: whoever asks next (after signing back in, say) gets a new one
  if (existing?.snapshot.error && existing.subscribers.size === 0) {
    close(path)
    existing = undefined
  }
  const entry = existing || open(path)
  if (entry.dropTimer) clearTimeout(entry.dropTimer)
  entry.subscribers.add(notify)
  return () => {
    entry.subscribers.delete(notify)
    if (entry.subscribers.size === 0) entry.dropTimer = setTimeout(() => close(path), KEEP_ALIVE_MS)
  }
}

// { value, loaded, error } for a database path. `value` is null while loading and when there's nothing at the path;
// pass a falsy path to use nothing (e.g. before a league is chosen). `T` is the shape the path is known to hold.
export const useLive = <T = unknown>(path: string | null | undefined | false): LiveSnapshot<T> => {
  const subscribe = useCallback((notify: () => void) => (path ? subscribeTo(path, notify) : () => {}), [path])
  const getSnapshot = useCallback(() => (path ? entries.get(path)?.snapshot || NOT_LOADED : NOT_LOADED), [path])
  return useSyncExternalStore(subscribe, getSnapshot) as LiveSnapshot<T>
}


// Stops every listener and forgets what they held (for tests, so one doesn't see the last one's data)
export const closeAllLive = () => Array.from(entries.keys()).forEach(close)
