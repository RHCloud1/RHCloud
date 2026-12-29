import { fetch } from '@tauri-apps/plugin-http'

import { rhcloudRequest } from '@/services/cmds'
import { version } from '@root/package.json'

import {
  activeBaseUrl,
  announcedHosts,
  applyDomainStatus,
  candidateBaseUrls,
  DEFAULT_BASE_URL,
  FETCH_DOMAIN_CONFIG,
  normalizeBaseUrl,
  orderBaseUrls,
  parseDomainStatus,
  rememberBaseUrl,
  unique,
} from './domains'
import { storage } from './storage'

const PROBE_PATH = '/api/v1/guest/comm/config'
const DOMAIN_CONFIG_URL =
  'https://gitee.com/FHQ666/chatgpt-on-wechat/raw/master/hc.json'
const DOMAIN_STATUS_PATH = '/app/domains.json'
/** The gift card shop (Card-issuance). */
export const SHOP_BASE_URL = 'https://pay.rhcloud.cc'

const REQUEST_TIMEOUT_MS = 8000
const ENTRY_TIMEOUT_MS = 10_000
const POST_ONCE_TIMEOUT_MS = 20_000
const SLOW_ENDPOINT_MS = 5000
const PROBE_TIMEOUT_MS = 3000
const DOMAIN_SELECT_TIMEOUT_MS = 6000
const DOMAIN_POOL_SIZE = 3
const DOMAIN_STATUS_INTERVAL_MS = 24 * 60 * 60 * 1000

// The raw cause (timeouts, DNS, domain names) means nothing to users.
export const NETWORK_ERROR =
  '无法连接 RHCloud 服务器，请检查网络后重试。如果已经开启代理，可以先断开再试。'
const SHOP_ERROR = '暂时连不上发卡站，请稍后再试，或点「网页购买」。'

export class ApiError extends Error {}
export class AuthExpiredError extends ApiError {}
/** The panel no longer takes the saved password; the message says why. */
export class LoginRefusedError extends AuthExpiredError {}
/** Something was sent but its answer never arrived: it may or may not have taken effect. */
export class UnconfirmedError extends ApiError {
  constructor() {
    super(
      '没有收到服务器的回应，这次操作可能已经生效。请先查看余额和订单，再决定是否重试。',
    )
  }
}

interface RequestOptions {
  token?: string
  /** Makes it a POST. */
  form?: Record<string, string>
  headers?: Record<string, string>
  timeoutMs?: number
}

interface Answer {
  status: number
  text: string
}

const headersOf = ({ token, form, headers }: RequestOptions) => ({
  Accept: 'application/json',
  'Cache-Control': 'no-cache',
  'Content-Language': 'zh-CN',
  ...(token ? { Authorization: token } : {}),
  ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
  ...headers,
})

const bodyOf = ({ form }: RequestOptions) =>
  form ? new URLSearchParams(form).toString() : undefined

/**
 * Asks through the app's own entry, which works where the panel's domains are blocked. Null when it
 * can't be used; the caller then goes on with the domains.
 */
const viaEntry = async (
  path: string,
  options: RequestOptions,
  probePath?: string,
): Promise<Answer | null> => {
  const answer = await rhcloudRequest({
    path,
    headers: { 'User-Agent': `RHCloud/${version}`, ...headersOf(options) },
    body: bodyOf(options) ?? null,
    timeout_ms: options.timeoutMs ?? ENTRY_TIMEOUT_MS,
    probe_path: probePath ?? null,
    ...announcedHosts(),
  })
  return answer && { status: answer.status, text: answer.body }
}

/** The same for requests that may be repeated: any failure is a reason to try the domains. */
const tryEntry = (path: string, options: RequestOptions) =>
  viaEntry(path, options).catch(() => null)

const viaDomain = async (
  url: string,
  options: RequestOptions,
): Promise<Answer> => {
  const response = await fetch(url, {
    method: options.form ? 'POST' : 'GET',
    headers: headersOf(options),
    body: bodyOf(options),
    signal: AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
  })
  return { status: response.status, text: await response.text() }
}

/** A domain that is not (or no longer) bound to the panel answers with an HTML page. */
const isPage = (text: string) =>
  !text.trim() || text.trimStart().startsWith('<')

/** Tries each panel domain; a domain answering within 5s is remembered for next time. */
const executeOn = async (
  baseUrls: string[],
  path: string,
  options: RequestOptions,
) => {
  let slow: { baseUrl: string; answer: Answer } | null = null
  for (const baseUrl of baseUrls) {
    const startedAt = Date.now()
    try {
      const answer = await viaDomain(baseUrl + path, options)
      if (isPage(answer.text)) continue
      if (Date.now() - startedAt <= SLOW_ENDPOINT_MS) {
        rememberBaseUrl(baseUrl)
        return answer
      }
      slow ??= { baseUrl, answer }
    } catch {
      // try the next domain
    }
  }
  if (!slow) throw new ApiError(NETWORK_ERROR)
  rememberBaseUrl(slow.baseUrl)
  return slow.answer
}

const execute = async (path: string, options: RequestOptions) => {
  const answer = await tryEntry(path, options)
  if (answer) return answer
  const tried = candidateBaseUrls()
  try {
    return await executeOn(tried, path, options)
  } catch (error) {
    // The gitee domain list is only fetched once every local domain has failed.
    const fresh = (await updateDomainConfig().catch(() => [])).filter(
      (url) => !tried.includes(url),
    )
    if (fresh.length === 0) throw error
    return executeOn(fresh, path, options)
  }
}

/** Panel and shop answer in the same format; only the panel's refusals are about the login. */
const parseAnswer = ({ status, text }: Answer, from: 'panel' | 'shop') => {
  let root: any
  try {
    root = JSON.parse(text)
  } catch {
    throw new ApiError(`服务器返回了无法识别的内容（HTTP ${status}）`)
  }
  const message: string = root?.message || root?.msg || ''
  if (from === 'panel') {
    const signedOut =
      status === 401 ||
      status === 403 ||
      root?.code === 401 ||
      ((root?.status === 'fail' || root?.status === 'error') &&
        /未登录|登录已过期/.test(message))
    if (signedOut)
      throw new AuthExpiredError(message || '登录已过期，请重新登录')
  }
  if (status >= 400 || root?.status === 'fail' || root?.status === 'error')
    throw new ApiError(message || `请求失败（HTTP ${status}）`)
  return root
}

/** Asks the panel, moving on to its other domains when one fails; may be sent more than once. */
export const ask = async (path: string, options: RequestOptions = {}) =>
  parseAnswer(await execute(path, options), 'panel')

/** For optional endpoints: only the domain in use is asked, a missing one is no reason to switch. */
export const askActiveDomain = async (path: string, token: string) => {
  const options = { token, timeoutMs: REQUEST_TIMEOUT_MS }
  const answer =
    (await tryEntry(path, options)) ??
    (await viaDomain(activeBaseUrl() + path, options).catch(() => null))
  if (!answer) throw new ApiError(NETWORK_ERROR)
  return parseAnswer(answer, 'panel')
}

const askShopDomain = async (path: string, options: RequestOptions) => {
  const answer = await viaDomain(SHOP_BASE_URL + path, options).catch(
    () => null,
  )
  if (!answer || isPage(answer.text)) throw new ApiError(SHOP_ERROR)
  return answer
}

/** Reads from the gift card shop: through the entry, or else from its own domain. */
export const askShop = async (
  path: string,
  headers: Record<string, string> = {},
) => {
  const options = { headers, timeoutMs: REQUEST_TIMEOUT_MS }
  return parseAnswer(
    (await tryEntry(path, options)) ?? (await askShopDomain(path, options)),
    'shop',
  )
}

/**
 * Posts something that must not happen twice (orders, gift cards): the way there is checked first,
 * then it goes out exactly once and is never repeated on another domain.
 */
const postOnce = async (
  path: string,
  options: RequestOptions,
  probePath: string,
  reachableBaseUrl: () => Promise<string>,
  from: 'panel' | 'shop',
) => {
  const once = { ...options, timeoutMs: POST_ONCE_TIMEOUT_MS }
  const unconfirmed = () => {
    throw new UnconfirmedError()
  }
  let answer = await viaEntry(path, once, probePath).catch(unconfirmed)
  if (!answer) {
    const baseUrl = await reachableBaseUrl()
    answer = await viaDomain(baseUrl + path, once).catch(unconfirmed)
  }
  if (!/^\s*[{[]/.test(answer.text)) unconfirmed()
  return parseAnswer(answer, from)
}

export const postToPanel = (
  path: string,
  token: string,
  form: Record<string, string>,
) =>
  postOnce(
    path,
    // The panel builds the address to return to after paying from the referer.
    { token, form, headers: { Referer: `${activeBaseUrl()}/` } },
    PROBE_PATH,
    ensureReachableBaseUrl,
    'panel',
  )

export const postToShop = (
  path: string,
  form: Record<string, string>,
  probePath: string,
) =>
  postOnce(
    path,
    { form },
    probePath,
    () => askShopDomain(probePath, {}).then(() => SHOP_BASE_URL),
    'shop',
  )

const probe = async (baseUrl: string) => {
  const { status, text } = await viaDomain(baseUrl + PROBE_PATH, {
    timeoutMs: PROBE_TIMEOUT_MS,
  })
  if (status >= 400 || isPage(text)) throw new ApiError(`HTTP ${status}`)
  return baseUrl
}

/**
 * Makes sure that the domain in use answers, or else moves to the fastest other one that does: a
 * page opened in the browser would load forever on a blocked domain.
 */
export const ensureReachableBaseUrl = async () => {
  const current = activeBaseUrl()
  try {
    return await probe(current)
  } catch {
    // look for another one
  }
  const others = candidateBaseUrls().filter((url) => url !== current)
  try {
    const fastest = await Promise.any(others.map(probe))
    rememberBaseUrl(fastest)
    return fastest
  } catch {
    // The gitee domain list is only fetched once every local domain has failed.
    const [fresh] = await updateDomainConfig()
    return probe(fresh).catch(() => {
      throw new ApiError(NETWORK_ERROR)
    })
  }
}

/** Downloads the domain list from gitee and keeps the 3 fastest reachable domains. */
export const updateDomainConfig = async () => {
  if (!FETCH_DOMAIN_CONFIG) throw new ApiError(NETWORK_ERROR)
  let root: any
  try {
    const url = `${DOMAIN_CONFIG_URL}?_t=${Date.now()}`
    root = JSON.parse((await viaDomain(url, {})).text)
  } catch {
    throw new ApiError(NETWORK_ERROR)
  }
  const domains = unique([
    ...(Array.isArray(root?.domains) ? root.domains.map(normalizeBaseUrl) : []),
    normalizeBaseUrl(root?.default),
  ])
  if (domains.length === 0) throw new ApiError(NETWORK_ERROR)
  const candidates = unique([DEFAULT_BASE_URL, ...domains])

  const reachable: string[] = []
  await Promise.race([
    Promise.allSettled(
      candidates.map((url) => probe(url).then((ok) => reachable.push(ok))),
    ),
    new Promise((resolve) => setTimeout(resolve, DOMAIN_SELECT_TIMEOUT_MS)),
  ])
  const effective = orderBaseUrls([
    ...reachable,
    ...candidates.filter((url) => !reachable.includes(url)),
  ]).slice(0, DOMAIN_POOL_SIZE)

  storage.remoteDefaultBaseUrl = effective[0]
  storage.remoteDomains = effective
  storage.domainConfigUpdatedAt = Date.now()
  rememberBaseUrl(effective[0])
  return effective
}

/**
 * Fetches the result of the weekly domain check, which also tells the newest version of the app.
 * Only through the entry, it isn't public. False when that didn't work.
 */
export const updateDomainStatus = async () => {
  const answer = await tryEntry(DOMAIN_STATUS_PATH, {})
  const status = answer && parseDomainStatus(answer.text)
  storage.domainStatusNext = Date.now() + DOMAIN_STATUS_INTERVAL_MS
  if (!answer || !status) return false
  applyDomainStatus(answer.text, status)
  return true
}

export const updateDomainStatusIfDue = async () => {
  const wait = storage.domainStatusNext - Date.now()
  // A longer wait than ever set means that the clock was changed.
  if (wait <= 0 || wait > DOMAIN_STATUS_INTERVAL_MS) await updateDomainStatus()
}

/** For the login page: finds out whether the panel can be reached, and gets the way there ready. */
export const checkLine = async () => {
  const entry = await tryEntry(PROBE_PATH, { timeoutMs: REQUEST_TIMEOUT_MS })
  if (!entry) await ensureReachableBaseUrl()
}
