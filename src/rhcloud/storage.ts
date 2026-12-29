import { rhcloudLoadSecrets, rhcloudSaveSecrets } from '@/services/cmds'

import type { SubscriptionInfo } from './api'
import type { SavedGiftOrder } from './gift-shop'

const PREFIX = 'rhcloud.'
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

const read = (key: string) => {
  try {
    return localStorage.getItem(PREFIX + key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(PREFIX + key)
    else localStorage.setItem(PREFIX + key, value)
  } catch {
    // Storage can be unavailable; the app then behaves as logged out.
  }
}

const readJson = <T>(key: string, fallback: T): T => {
  const raw = read(key)
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export interface Session {
  email: string
  token: string
  /** Kept only when "remember password" is on, for silent re-login. */
  password: string
  loginAt: number
}

/** Kept in a file that only this Windows user can decrypt, and in memory while the app runs. */
interface Secrets {
  session?: Session | null
  /** The gift card order being paid; kept until the card is on the account, also after signing out. */
  giftOrder?: SavedGiftOrder | null
}

let secrets: Secrets = {}
let saving: Promise<boolean> = Promise.resolve(true)

const saveSecrets = (patch: Secrets) => {
  secrets = { ...secrets, ...patch }
  const text =
    secrets.session || secrets.giftOrder ? JSON.stringify(secrets) : ''
  // One after the other, so that the last change is the one that stays.
  saving = saving
    .then(() => rhcloudSaveSecrets(text))
    .then(() => true)
    .catch((error) => {
      console.warn('[rhcloud] cannot save the account', error)
      return false
    })
  return saving
}

const readSecrets = async () => {
  try {
    secrets = JSON.parse((await rhcloudLoadSecrets()) || '{}') ?? {}
  } catch (error) {
    console.warn('[rhcloud] cannot read the saved account', error)
  }
  // Up to 1.0.8 the session was kept here, readable for everyone.
  const plain = readJson<Session | null>('session', null)
  if (!plain) return
  const session = secrets.session ?? plain
  if (await saveSecrets({ session })) write('session', null)
}

let loading: Promise<void> | null = null

/** Has to be done before the first page is drawn: it decides whether that is the login page. */
export const loadSecrets = () => {
  loading ??= readSecrets()
  return loading
}

export const storage = {
  get baseUrl() {
    return read('baseUrl') ?? ''
  },
  set baseUrl(value: string) {
    write('baseUrl', value)
  },
  get remoteDefaultBaseUrl() {
    return read('remoteDefaultBaseUrl') ?? ''
  },
  set remoteDefaultBaseUrl(value: string) {
    write('remoteDefaultBaseUrl', value)
  },
  get remoteDomains(): string[] {
    return readJson<string[]>('remoteDomains', [])
  },
  set remoteDomains(value: string[]) {
    write('remoteDomains', JSON.stringify(value))
  },
  get domainConfigUpdatedAt() {
    return Number(read('domainConfigUpdatedAt') ?? 0)
  },
  set domainConfigUpdatedAt(value: number) {
    write('domainConfigUpdatedAt', String(value))
  },

  /** What the panel's server says about its domains and the newest version, as received. */
  get domainStatus() {
    return read('domainStatus') ?? ''
  },
  set domainStatus(value: string) {
    write('domainStatus', value)
  },
  get domainStatusNext() {
    return Number(read('domainStatusNext') ?? 0)
  },
  set domainStatusNext(value: number) {
    write('domainStatusNext', String(value))
  },
  /** The version of the app that was offered to the user last. */
  get announcedUpdate() {
    return read('announcedUpdate') ?? ''
  },
  set announcedUpdate(value: string) {
    write('announcedUpdate', value)
  },

  get session(): Session | null {
    return secrets.session ?? null
  },
  set session(value: Session | null) {
    void saveSecrets({ session: value })
  },
  get giftOrder(): SavedGiftOrder | null {
    return secrets.giftOrder ?? null
  },
  set giftOrder(value: SavedGiftOrder | null) {
    void saveSecrets({ giftOrder: value })
  },
  /** Last email typed on the login page, kept after logout. */
  get lastEmail() {
    return read('lastEmail') ?? ''
  },
  set lastEmail(value: string) {
    write('lastEmail', value)
  },
  get rememberPassword() {
    return read('rememberPassword') !== 'false'
  },
  set rememberPassword(value: boolean) {
    write('rememberPassword', String(value))
  },

  get profileUid() {
    return read('profileUid') ?? ''
  },
  set profileUid(value: string) {
    write('profileUid', value || null)
  },
  get subscription(): SubscriptionInfo | null {
    return readJson<SubscriptionInfo | null>('subscription', null)
  },
  set subscription(value: SubscriptionInfo | null) {
    write('subscription', value ? JSON.stringify(value) : null)
  },
  /** The plan and link the profile was last downloaded for. */
  get syncedPlan() {
    return read('syncedPlan') ?? ''
  },
  set syncedPlan(value: string) {
    write('syncedPlan', value)
  },
  get lastSyncAt() {
    return Number(read('lastSyncAt') ?? 0)
  },
  set lastSyncAt(value: number) {
    write('lastSyncAt', value ? String(value) : null)
  },
}

/** Sessions older than 30 days send the user back to the login page, as on Android. */
export const hasFreshSession = () => {
  const session = storage.session
  return Boolean(
    session?.token && Date.now() - session.loginAt < SESSION_MAX_AGE_MS,
  )
}
