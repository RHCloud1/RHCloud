import {
  deleteProfile,
  getProfiles,
  importProfile,
  patchProfile,
  patchProfilesConfig,
  patchVergeConfig,
  updateProfile,
} from '@/services/cmds'
import { openExternalUrl } from '@/utils/open-external-url'

import {
  ApiError,
  AuthExpiredError,
  clashSubscribeUrl,
  ensureReachableBaseUrl,
  fetchSubscription,
  login,
  LoginRefusedError,
  panelUrls,
  quickLoginUrl,
  register,
  resetPassword,
  subscriptionStatus,
  SubscriptionRequiredError,
  type SubscriptionInfo,
  UnconfirmedError,
} from './api'
import { createAge, markOutdated } from './state'
import { hasFreshSession, storage, type Session } from './storage'

export const PROFILE_NAME = 'RHCloud'

const PROFILE_OPTION: IProfileOption = {
  with_proxy: false,
  self_proxy: false,
  update_interval: 24 * 60,
  allow_auto_update: true,
  timeout_seconds: 30,
}

const startSession = (
  email: string,
  token: string,
  password: string,
  remember: boolean,
) => {
  storage.lastEmail = email
  storage.rememberPassword = remember
  storage.session = {
    email,
    token,
    password: remember ? password : '',
    loginAt: Date.now(),
  }
}

export const signIn = async (
  email: string,
  password: string,
  remember: boolean,
) => startSession(email, await login(email, password), password, remember)

/** Creates an account and signs in to it, with the password remembered. */
export const signUp = async (
  email: string,
  password: string,
  emailCode: string,
  inviteCode: string,
) => {
  const token = await register(email, password, emailCode, inviteCode)
  startSession(email, token, password, true)
}

/**
 * Sets a new password for a forgotten one and signs in with it. Without an answer to the change,
 * the login tells whether it went through.
 */
export const signInWithNewPassword = async (
  email: string,
  password: string,
  emailCode: string,
) => {
  const confirmed = await resetPassword(email, password, emailCode).then(
    () => true,
    (error) => {
      if (error instanceof UnconfirmedError) return false
      throw error
    },
  )
  const token = await login(email, password).catch((error) => {
    throw new ApiError(
      confirmed
        ? `密码已重设，但登录没有成功：${error instanceof Error ? error.message : error} 请返回登录页，用新密码登录。`
        : '没有收到回应，密码可能已经改了。请先返回登录页，用新密码登录试试；不行再重新获取验证码。',
    )
  })
  startSession(email, token, password, true)
}

/** Only what the panel says about the account counts: a server problem must not sign anyone out. */
const loginRefusal = (error: unknown) => {
  const message = error instanceof Error ? error.message : ''
  if (message.includes('停止使用')) return new LoginRefusedError(message)
  if (message.includes('密码错误'))
    return new LoginRefusedError('登录已失效，请用新密码重新登录')
  return error
}

const logInAgain = async (session: Session) => {
  const token = await login(session.email, session.password).catch((error) => {
    throw loginRefusal(error)
  })
  // Not after a sign-out, and with the password that may have been changed meanwhile.
  const current = storage.session
  if (current?.email === session.email)
    storage.session = { ...current, token, loginAt: Date.now() }
  return token
}

/** Re-logs in with the saved password when the panel says the token expired. */
export const withFreshToken = async <T>(run: (token: string) => Promise<T>) => {
  const session = storage.session
  if (!session?.token) throw new AuthExpiredError('请先登录')
  try {
    return await run(session.token)
  } catch (error) {
    if (!(error instanceof AuthExpiredError) || !session.password) throw error
    return run(await logInAgain(session))
  }
}

/** A session past 30 days signs in again with the saved password instead of logging out. */
export const renewStaleSession = async () => {
  const session = storage.session
  if (hasFreshSession()) return true
  if (!session?.token || !session.password) return false
  try {
    await logInAgain(session)
    return true
  } catch {
    return false
  }
}

/** The browser doesn't use the app's own entry, so the address has to work without it. */
const openInBrowser = async (link: () => string | Promise<string>) => {
  await ensureReachableBaseUrl().catch(() => {})
  await openExternalUrl(await link())
}

/** Opens a panel page in the browser, signed in when the panel hands out a login link. */
export const openPanel = async (page: 'dashboard' | 'plan' | 'ticket') => {
  await openInBrowser(() =>
    withFreshToken((token) => quickLoginUrl(token, page)).catch(() =>
      panelUrls[page](),
    ),
  )
  // The user may buy or change something over there.
  markOutdated()
}

const infoAge = createAge()

export const refreshSubscriptionInfo = () =>
  withFreshToken(async (token) => {
    const done = infoAge.start()
    const info = await fetchSubscription(token)
    storage.subscription = info
    done()
    return info
  })

/** The plan if the panel has just reported it, otherwise null. */
export const recentSubscriptionInfo = () =>
  infoAge.isRecent() ? storage.subscription : null

const findProfile = async (url: string) => {
  const { items = [], current } = await getProfiles()
  const remote = (items ?? []).filter((item) => item.type === 'remote')
  const item =
    remote.find((it) => it.uid === storage.profileUid) ??
    remote.find((it) => it.url === url) ??
    remote.find((it) => it.name === PROFILE_NAME)
  return { item, current }
}

/** Not on the first start with a new data folder, as after the update from 1.0.9. */
export const hasProfile = async () => {
  const uid = storage.profileUid
  if (!uid) return false
  const { items } = await getProfiles()
  return (items ?? []).some((item) => item.uid === uid)
}

/** Imports or refreshes the single RHCloud profile and makes it the active one. */
const applyProfile = async (url: string) => {
  let { item, current } = await findProfile(url)
  if (!item?.uid) {
    await importProfile(url, PROFILE_OPTION)
    ;({ item, current } = await findProfile(url))
    if (!item?.uid) throw new Error('订阅已下载，但没有找到对应的配置')
    await patchProfile(item.uid, { name: PROFILE_NAME, option: PROFILE_OPTION })
  } else {
    if (
      item.url !== url ||
      item.name !== PROFILE_NAME ||
      item.option?.update_interval !== PROFILE_OPTION.update_interval
    ) {
      await patchProfile(item.uid, {
        url,
        name: PROFILE_NAME,
        option: PROFILE_OPTION,
      })
    }
    await updateProfile(item.uid, PROFILE_OPTION)
  }
  storage.profileUid = item.uid
  if (current !== item.uid) {
    await patchProfilesConfig({ current: item.uid })
  }
}

/** Without the domain of the link, which depends on how the panel was reached. */
const planMark = (info: SubscriptionInfo) =>
  `${info.planId} ${info.subscribeUrl.replace(/^https?:\/\/[^/]+/i, '')}`

/** Whether the profile was downloaded for this plan and this link. */
export const isSyncedFor = (info: SubscriptionInfo) =>
  storage.syncedPlan === planMark(info)

const downloadProfile = async (info: SubscriptionInfo) => {
  await applyProfile(clashSubscribeUrl(info.subscribeUrl))
  storage.lastSyncAt = Date.now()
  storage.syncedPlan = planMark(info)
  return info
}

/**
 * Imports the Clash Meta profile, or refuses when the subscription is unusable. A plan that was
 * seen active a moment ago is not asked for again.
 */
export const syncSubscription = async (): Promise<SubscriptionInfo> => {
  const known = recentSubscriptionInfo()
  if (known && subscriptionStatus(known) === 'active') {
    try {
      return await downloadProfile(known)
    } catch {
      // The link may have been replaced on another device since: ask for the current one.
    }
  }
  const info = await refreshSubscriptionInfo()
  const status = subscriptionStatus(info)
  if (status !== 'active') throw new SubscriptionRequiredError(info, status)
  return downloadProfile(info)
}

export const signOut = async () => {
  await patchVergeConfig({
    enable_system_proxy: false,
    enable_tun_mode: false,
  }).catch(() => {})
  const uid = storage.profileUid
  if (uid) await deleteProfile(uid).catch(() => {})
  storage.session = null
  storage.subscription = null
  storage.lastSyncAt = 0
  storage.syncedPlan = ''
  storage.profileUid = ''
}
