import { useSyncExternalStore } from 'react'

/** A small store outside of React, so that what is going on there survives a change of page. */
export const createState = <T extends object>(initial: T) => {
  let state = initial
  const listeners = new Set<() => void>()
  const get = () => state
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  return {
    get,
    set: (patch: Partial<T>) => {
      state = { ...state, ...patch }
      listeners.forEach((listener) => listener())
    },
    useValue: () => useSyncExternalStore(subscribe, get),
  }
}

const RECENT_MS = 5 * 60_000
const RETRY_MS = 10_000

let changes = 0

/** The panel may have something else by now: whatever was loaded before is no longer recent. */
export const markOutdated = () => {
  changes += 1
}

export interface Reloader {
  /** After a change, which may concern what the other pages show as well. */
  (): Promise<void>
  /** For a page that opens or comes back into view. */
  ifOutdated: () => Promise<void>
}

/**
 * One run at a time. A call in between makes it run once more, because what is on its way by then
 * may already be outdated. `load` tells whether it got everything.
 */
export const createReloader = (load: () => Promise<boolean>): Reloader => {
  let running = false
  let again = false
  let seen = -1
  let startedAt = 0
  let loadedAt = 0

  const run = async () => {
    if (running) {
      again = true
      return
    }
    running = true
    try {
      do {
        again = false
        seen = changes
        startedAt = Date.now()
        if (await load()) loadedAt = startedAt
      } while (again)
    } finally {
      running = false
    }
  }

  const isOutdated = () => {
    if (seen !== changes) return true
    const now = Date.now()
    return now - loadedAt > RECENT_MS && now - startedAt > RETRY_MS
  }

  return Object.assign(
    () => {
      markOutdated()
      return run()
    },
    { ifOutdated: async () => (isOutdated() ? run() : undefined) },
  )
}
