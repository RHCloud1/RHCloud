import { activeBaseUrl, isKnownPanelUrl, normalizeKnownUrl } from './domains'
import { failure, toNumber } from './json'
import {
  ApiError,
  ask,
  AuthExpiredError,
  LoginRefusedError,
  NETWORK_ERROR,
  postToPanel,
  UnconfirmedError,
} from './request'

export {
  ApiError,
  AuthExpiredError,
  LoginRefusedError,
  NETWORK_ERROR,
  UnconfirmedError,
}
export { activeBaseUrl, isKnownPanelUrl, normalizeKnownUrl }
export { checkLine, ensureReachableBaseUrl } from './request'

const LOGIN_PATH = '/api/v1/passport/auth/login'
const REGISTER_PATH = '/api/v1/passport/auth/register'
const FORGET_PATH = '/api/v1/passport/auth/forget'
const SEND_EMAIL_CODE_PATH = '/api/v1/passport/comm/sendEmailVerify'
const GUEST_CONFIG_PATH = '/api/v1/guest/comm/config'
const SUBSCRIBE_INFO_PATH = '/api/v1/user/getSubscribe'
const QUICK_LOGIN_PATH = '/api/v1/user/getQuickLoginUrl'
const CLIENT_SUBSCRIBE_PATH = '/api/v1/client/subscribe'

/** The panel sends no error code, only its text. */
const EMAIL_EXISTS = '邮箱已在系统中存在'

export const MIN_PASSWORD_LENGTH = 8

export type SubscriptionStatus =
  | 'active'
  | 'noPlan'
  | 'expired'
  | 'trafficExhausted'
  | 'missingSubscribeUrl'

export interface SubscriptionInfo {
  planId: number
  planName: string
  subscribeUrl: string
  upload: number
  download: number
  transferEnable: number
  /** Unix seconds, 0 = never expires. */
  expiredAt: number
}

export class EmailRegisteredError extends ApiError {}

export class SubscriptionRequiredError extends ApiError {
  constructor(
    readonly subscription: SubscriptionInfo,
    readonly status: SubscriptionStatus,
  ) {
    super(subscriptionMessage(status))
  }
}

export const subscriptionMessage = (status: SubscriptionStatus) =>
  ({
    active: '订阅正常',
    noPlan: '当前账户还没有购买套餐',
    expired: '套餐已到期，请续费后再连接',
    trafficExhausted: '本月流量已用完，请续费或升级套餐',
    missingSubscribeUrl: '没有获取到订阅地址，请稍后再试',
  })[status]

const authToken = (root: any) => {
  const data = root?.data ?? root
  const token: unknown =
    data?.auth_data?.token || data?.auth_data || data?.token || data?.authData
  if (typeof token !== 'string' || !token)
    throw new ApiError(root?.message || '登录失败，没有拿到登录凭证')
  return token
}

export const login = async (email: string, password: string) =>
  authToken(await ask(LOGIN_PATH, { form: { email, password } }))

export interface RegisterConfig {
  emailVerify: boolean
  inviteRequired: boolean
  /** Empty when every address may register. */
  emailSuffixes: string[]
}

export const fetchRegisterConfig = async (): Promise<RegisterConfig> => {
  const root = await ask(GUEST_CONFIG_PATH)
  const data = root?.data ?? root
  // A list when the whitelist is on, 0 or false when it is off.
  const suffixes = data?.email_whitelist_suffix
  return {
    emailVerify: toNumber(data?.is_email_verify) === 1,
    inviteRequired: toNumber(data?.is_invite_force) === 1,
    emailSuffixes: Array.isArray(suffixes)
      ? suffixes.filter((suffix) => typeof suffix === 'string' && suffix.trim())
      : [],
  }
}

export const sendEmailCode = async (email: string) => {
  await ask(SEND_EMAIL_CODE_PATH, { form: { email } })
}

/** Creates the account and returns its token. */
export const register = async (
  email: string,
  password: string,
  emailCode: string,
  inviteCode: string,
) =>
  authToken(
    await ask(REGISTER_PATH, {
      form: {
        email,
        password,
        ...(emailCode ? { email_code: emailCode } : {}),
        ...(inviteCode ? { invite_code: inviteCode } : {}),
      },
    }).catch((error) => {
      if (error instanceof ApiError && error.message === EMAIL_EXISTS)
        throw new EmailRegisteredError(EMAIL_EXISTS)
      throw error
    }),
  )

/** Sets a new password with an emailed code. Sent only once: a code that worked is used up. */
export const resetPassword = async (
  email: string,
  password: string,
  emailCode: string,
) => {
  await postToPanel(FORGET_PATH, '', {
    email,
    password,
    email_code: emailCode,
  })
}

export const fetchSubscription = async (
  token: string,
): Promise<SubscriptionInfo> => {
  const root = await ask(SUBSCRIBE_INFO_PATH, { token })
  const data = root?.data ?? root
  return {
    planId: toNumber(data?.plan_id),
    planName: data?.plan?.name || data?.plan_name || '',
    subscribeUrl: normalizeKnownUrl(data?.subscribe_url || ''),
    upload: toNumber(data?.u),
    download: toNumber(data?.d),
    transferEnable: toNumber(data?.transfer_enable),
    expiredAt: toNumber(data?.expired_at),
  }
}

export const subscriptionStatus = (
  info: SubscriptionInfo,
  now = Date.now(),
): SubscriptionStatus => {
  const expiresAt =
    info.expiredAt > 100000000000 ? info.expiredAt : info.expiredAt * 1000
  if (info.planId <= 0 && !info.planName) return 'noPlan'
  if (expiresAt > 0 && expiresAt <= now) return 'expired'
  if (
    info.transferEnable > 0 &&
    info.upload + info.download >= info.transferEnable
  )
    return 'trafficExhausted'
  if (!info.subscribeUrl) return 'missingSubscribeUrl'
  return 'active'
}

/**
 * One-time link (valid for a minute) that opens a panel page already signed in. The
 * panel builds it on its own app_url, so it is moved onto the domain in use.
 */
export const quickLoginUrl = async (token: string, redirect: string) => {
  const root = await ask(QUICK_LOGIN_PATH, { token, form: { redirect } })
  const link: string = typeof root?.data === 'string' ? root.data : ''
  const hash = link.indexOf('/#/login?verify=')
  if (hash < 0) throw failure(root)
  return activeBaseUrl() + link.slice(hash)
}

/** Subscribe link in Clash Meta format; mihomo needs `flag=meta` from Xboard. */
export const clashSubscribeUrl = (subscribeUrl: string) => {
  const url = normalizeKnownUrl(
    subscribeUrl || activeBaseUrl() + CLIENT_SUBSCRIBE_PATH,
  )
  if (/[?&]flag=/.test(url)) return url
  return url + (url.includes('?') ? '&' : '?') + 'flag=meta'
}

export const panelUrls = {
  dashboard: () => `${activeBaseUrl()}/#/dashboard`,
  plan: () => `${activeBaseUrl()}/#/plan`,
}
