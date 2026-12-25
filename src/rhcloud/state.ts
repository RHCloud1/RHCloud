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

/** Knows whether what was loaded is recent enough to go on with it. */
export const createAge = () => {
  let seen = -1
  let loadedAt = 0
  return {
    /** Call it before loading, and what it returns once that has worked. */
    start: () => {
      const before = changes
      const startedAt = Date.now()
      return () => {
        seen = before
        loadedAt = startedAt
      }
    },
    isRecent: () => seen === changes && Date.now() - loadedAt <= RECENT_MS,
    expire: () => {
      seen = -1
    },
  }
}

export interface Reloader {
  /** After a change, which may concern what the other pages show as well. */
  (): Promise<void>
  /** For a page that opens or comes back into view. */
  ifOutdated: () => Promise<void>
  /** The next `ifOutdated` loads in any case. */
  expire: () => void
}

/**
 * One run at a time. A call in between makes it run once more, because what is on its way by then
 * may already be outdated. `load` tells whether it got everything.
 */
export const createReloader = (load: () => Promise<boolean>): Reloader => {
  const age = createAge()
  let running = false
  let again = false
  let triedAt = 0
  let triedAfter = -1

  const run = async () => {
    if (running) {
      again = true
      return
    }
    running = true
    try {
      do {
        again = false
        triedAt = Date.now()
        triedAfter = changes
        const done = age.start()
        if (await load()) done()
      } while (again)
    } finally {
      running = false
    }
  }

  const isDue = () =>
    !age.isRecent() &&
    (triedAfter !== changes || Date.now() - triedAt > RETRY_MS)

  return Object.assign(
    () => {
      markOutdated()
      return run()
    },
    {
      ifOutdated: async () => (isDue() ? run() : undefined),
      expire: () => {
        age.expire()
        triedAfter = -1
      },
    },
  )
}
