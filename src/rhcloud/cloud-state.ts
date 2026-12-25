import { showNotice } from '@/services/notice-service'

import {
  AuthExpiredError,
  LoginRefusedError,
  SubscriptionRequiredError,
  subscriptionStatus,
  type SubscriptionInfo,
} from './api'
import { createState, markOutdated } from './state'
import { storage } from './storage'
import {
  isSyncedFor,
  recentSubscriptionInfo,
  refreshSubscriptionInfo,
  syncSubscription,
} from './sync'

interface CloudState {
  info: SubscriptionInfo | null
  lastSyncAt: number
  syncing: boolean
  error: string
  /** Why the panel no longer accepts the login; the layout then leads to the login page. */
  expired: string
}

/** Every screen sees the same subscription and sync state. */
export const cloudState = createState<CloudState>({
  info: storage.subscription,
  lastSyncAt: storage.lastSyncAt,
  syncing: false,
  error: '',
  expired: '',
})

/** Takes over what a sign-in or sign-out has stored. */
export const reloadCloudState = () =>
  cloudState.set({
    info: storage.subscription,
    lastSyncAt: storage.lastSyncAt,
    error: '',
    expired: '',
  })

/** What to tell the user about `error`; also notices when the login is over. */
export const describeError = (error: unknown) => {
  if (error instanceof AuthExpiredError)
    cloudState.set({
      expired:
        error instanceof LoginRefusedError
          ? error.message
          : '登录已过期，请重新登录',
    })
  return error instanceof Error ? error.message : String(error)
}

/** Shows `error`, unless it leads to the login page, which says so itself. */
export const notifyError = (error: unknown, duration?: number) => {
  const message = describeError(error)
  if (!(error instanceof AuthExpiredError)) showNotice.error(message, duration)
}

let syncPromise: Promise<boolean> | null = null

/** Runs one subscription sync at a time; resolves false when it failed. */
export const runSync = () => {
  syncPromise ??= (async () => {
    cloudState.set({ syncing: true, error: '' })
    try {
      const info = await syncSubscription()
      cloudState.set({ info, lastSyncAt: storage.lastSyncAt })
      return true
    } catch (error) {
      if (error instanceof SubscriptionRequiredError)
        cloudState.set({ info: error.subscription })
      cloudState.set({ error: describeError(error) })
      return false
    } finally {
      cloudState.set({ syncing: false })
      syncPromise = null
    }
  })()
  return syncPromise
}

/** For when nodes or credentials have just changed: a sync that is already running may miss that. */
export const resync = async () => {
  await syncPromise
  markOutdated()
  return runSync()
}

const CATCH_UP_RETRY_MS = 5 * 60 * 1000
let caughtUpAt = 0

/**
 * Also syncs when the panel has another link or plan than the profile was downloaded for. Users
 * never see the link, and the nodes stop working when it is reset.
 */
export const refreshInfo = async () => {
  try {
    if (!recentSubscriptionInfo())
      cloudState.set({ info: await refreshSubscriptionInfo() })
  } catch (error) {
    console.warn('[rhcloud] refresh failed', describeError(error))
    return
  }
  const info = recentSubscriptionInfo()
  if (!info || subscriptionStatus(info) !== 'active' || isSyncedFor(info))
    return
  if (Date.now() - caughtUpAt < CATCH_UP_RETRY_MS) return
  caughtUpAt = Date.now()
  if (await runSync()) caughtUpAt = 0
}
