import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { createReloader, markOutdated } from './state'

const MINUTE = 60_000

beforeEach(() => void vi.useFakeTimers({ now: 1_800_000_000_000 }))
afterEach(() => void vi.useRealTimers())

it('asks the panel again only when what it has is old or may have changed', async () => {
  const loadStore = vi.fn(async () => true)
  const loadAccount = vi.fn(async () => true)
  const store = createReloader(loadStore)
  const account = createReloader(loadAccount)

  for (let visit = 0; visit < 5; visit++) {
    await store.ifOutdated()
    await account.ifOutdated()
    vi.advanceTimersByTime(MINUTE / 2)
  }
  expect(loadStore).toHaveBeenCalledTimes(1)
  expect(loadAccount).toHaveBeenCalledTimes(1)

  // A purchase reloads the store; the account page has not seen it yet.
  await store()
  await store.ifOutdated()
  expect(loadStore).toHaveBeenCalledTimes(2)
  await account.ifOutdated()
  expect(loadAccount).toHaveBeenCalledTimes(2)

  vi.advanceTimersByTime(1000)
  markOutdated()
  vi.advanceTimersByTime(1000)
  await store.ifOutdated()
  expect(loadStore).toHaveBeenCalledTimes(3)

  vi.advanceTimersByTime(6 * MINUTE)
  await store.ifOutdated()
  expect(loadStore).toHaveBeenCalledTimes(4)
})

it('tries again soon after a failure, but not on every visit', async () => {
  const load = vi.fn(async () => false)
  const reloader = createReloader(load)
  await reloader.ifOutdated()
  await reloader.ifOutdated()
  expect(load).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(11_000)
  await reloader.ifOutdated()
  expect(load).toHaveBeenCalledTimes(2)
})
