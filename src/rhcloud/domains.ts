import { storage } from './storage'

// Ported from RHCloud-box (Android) RHCloudApi.kt so both clients pick panel domains the same way.
export const DEFAULT_BASE_URL = 'https://cad.rhcloud.cc'
const BUILT_IN_BASE_URLS = [
  'https://cad.rhcloud.cc',
  'https://abc.rhcloud.cc',
  'https://abs.rhcloud.cc',
  'https://rhc.rhcloud.cc',
  'https://syn.rhcloud.cc',
  'https://sys.rhcloud.cc',
  'https://syn.ffhy.uk',
  'https://sys.ffhy.uk',
  'https://www.rhcloud.cc',
  'https://www.ffhy.uk',
]
// Set by src-tauri/src/rhcloud/edition.rs: the "-s" edition only ever uses the built-in domains.
export const FETCH_DOMAIN_CONFIG = !(globalThis as { __RHCLOUD_S__?: boolean })
  .__RHCLOUD_S__

const isWww = (baseUrl: string) => {
  try {
    return new URL(baseUrl).host.startsWith('www.')
  } catch {
    return false
  }
}

export const normalizeBaseUrl = (value: unknown): string => {
  if (typeof value !== 'string' || !value.trim()) return ''
  try {
    const trimmed = value.trim()
    const url = new URL(
      trimmed.includes('://') ? trimmed : `https://${trimmed}`,
    )
    return url.protocol === 'https:' ? url.origin : ''
  } catch {
    return ''
  }
}

export const unique = (list: string[]) => [...new Set(list.filter(Boolean))]

/** Default domain first, then non-www domains, www domains last. */
export const orderBaseUrls = (list: string[]) =>
  unique([
    ...(list.includes(DEFAULT_BASE_URL) ? [DEFAULT_BASE_URL] : []),
    ...list.filter((url) => url !== DEFAULT_BASE_URL && !isWww(url)),
    ...list.filter((url) => url !== DEFAULT_BASE_URL && isWww(url)),
  ])

export interface DomainStatus {
  baseUrls: string[]
  /** Probably blocked in China, or down. */
  doubtful: Set<string>
}

/**
 * The result of the weekly check on the panel's server. That check runs abroad and misses a lot, so
 * it only changes the order: nothing is dropped, and whether a domain works is still tried from
 * here. Null when `text` is something else.
 */
export const parseDomainStatus = (text: string): DomainStatus | null => {
  let root: any
  try {
    root = JSON.parse(text)
  } catch {
    return null
  }
  if (root?.version !== 1 || !Array.isArray(root.domains)) return null
  const domains = (root.domains as any[])
    .map((item) => ({
      baseUrl: normalizeBaseUrl(item?.url),
      doubtful: item?.blocked === true || item?.up === false,
    }))
    .filter(({ baseUrl }) => baseUrl)
  if (domains.length === 0) return null
  return {
    baseUrls: domains.map(({ baseUrl }) => baseUrl),
    doubtful: new Set(
      domains.filter(({ doubtful }) => doubtful).map(({ baseUrl }) => baseUrl),
    ),
  }
}

/** Moves the doubtful domains to the end, otherwise the order is kept. */
export const doubtfulLast = (
  baseUrls: string[],
  status: DomainStatus | null,
) => {
  if (!status) return baseUrls
  const isDoubtful = (url: string) => status.doubtful.has(url)
  return [
    ...baseUrls.filter((url) => !isDoubtful(url)),
    ...baseUrls.filter(isDoubtful),
  ]
}

const configuredBaseUrls = () => {
  const status = parseDomainStatus(storage.domainStatus)
  const baseUrls = FETCH_DOMAIN_CONFIG
    ? unique([
        normalizeBaseUrl(storage.remoteDefaultBaseUrl),
        ...storage.remoteDomains.map(normalizeBaseUrl),
        ...(status?.baseUrls ?? []),
        ...BUILT_IN_BASE_URLS,
      ])
    : BUILT_IN_BASE_URLS
  return doubtfulLast(orderBaseUrls(baseUrls), status)
}

export const activeBaseUrl = () => {
  const configured = configuredBaseUrls()
  const remembered = storage.baseUrl
  if (remembered && configured.includes(remembered)) return remembered
  const remote = normalizeBaseUrl(storage.remoteDefaultBaseUrl)
  return remote && configured.includes(remote) ? remote : configured[0]
}

export const rememberBaseUrl = (baseUrl: string) => {
  if (configuredBaseUrls().includes(baseUrl)) storage.baseUrl = baseUrl
}

/** The domains to try, the one in use first. */
export const candidateBaseUrls = () => {
  const preferred = activeBaseUrl()
  const others = configuredBaseUrls().filter((url) => url !== preferred)
  return isWww(preferred) ? [...others, preferred] : [preferred, ...others]
}

/** Keeps the result of the weekly check and leaves the domain in use if that became doubtful. */
export const applyDomainStatus = (text: string, status: DomainStatus) => {
  storage.domainStatus = text
  if (!status.doubtful.has(activeBaseUrl())) return
  const good = configuredBaseUrls().find((url) => !status.doubtful.has(url))
  if (good) rememberBaseUrl(good)
}

export const isKnownPanelUrl = (url: string) => {
  try {
    const host = new URL(url).host
    return configuredBaseUrls().some((base) => new URL(base).host === host)
  } catch {
    return false
  }
}

/** Points a panel URL (e.g. the subscribe link) at the domain that currently works. */
export const normalizeKnownUrl = (url: string) => {
  if (!/^https?:\/\//.test(url) || !isKnownPanelUrl(url)) return url
  const parsed = new URL(url)
  return activeBaseUrl() + parsed.pathname + parsed.search
}
