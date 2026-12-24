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

/**
 * One run at a time. A call in between makes it run once more, because what is on its way by then
 * may already be outdated.
 */
export const createReloader = (load: () => Promise<void>) => {
  let running = false
  let again = false
  return async () => {
    if (running) {
      again = true
      return
    }
    running = true
    try {
      do {
        again = false
        await load()
      } while (again)
    } finally {
      running = false
    }
  }
}
