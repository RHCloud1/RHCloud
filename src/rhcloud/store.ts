import { failure, requireObject, requireObjects, toInt, toNumber } from './json'
import { ask, askActiveDomain, postToPanel, SHOP_BASE_URL } from './request'

/*
 * Buying a plan through the panel's user API, ported from RHCloud-box (Android) RHCloudStore.kt.
 * All amounts are in cents, as the panel counts them. Whatever changes something is sent once and
 * on one way only, so that a lost answer never turns into a second order or redemption.
 */

export const ORDER_UNPAID = 0
export const ORDER_PROCESSING = 1
export const ORDER_CANCELLED = 2
export const ORDER_COMPLETED = 3
export const ORDER_DISCOUNTED = 4

const MAX_FEATURES = 8

export interface Period {
  key: string
  label: string
  unit: string
  /** 0 = pay once. */
  months: number
}

export const PERIODS: readonly Period[] = [
  { key: 'month_price', label: '月付', unit: '/ 月', months: 1 },
  { key: 'quarter_price', label: '季付', unit: '/ 季', months: 3 },
  { key: 'half_year_price', label: '半年付', unit: '/ 半年', months: 6 },
  { key: 'year_price', label: '年付', unit: '/ 年', months: 12 },
  { key: 'two_year_price', label: '两年付', unit: '/ 两年', months: 24 },
  { key: 'three_year_price', label: '三年付', unit: '/ 三年', months: 36 },
  { key: 'onetime_price', label: '一次性', unit: '一次性', months: 0 },
]

const periodOf = (key: unknown) =>
  PERIODS.find((period) => period.key === key) ?? null

export interface FeatureLink {
  start: number
  end: number
  url: string
}

/** One line of a plan description; `links` are the parts of `text` that open a page. */
export interface Feature {
  text: string
  links: FeatureLink[]
}

export interface Plan {
  id: number
  name: string
  features: Feature[]
  trafficGb: number
  /** Mbps, 0 = no limit. */
  speedLimit: number
  /** 0 = no limit. */
  deviceLimit: number
  /** Only the periods that are offered. */
  prices: Partial<Record<string, number>>
  soldOut: boolean
  renewable: boolean
}

export interface Account {
  balance: number
  planId: number
  /** Unix seconds; 0 = never expires (or no plan). */
  expiredAt: number
  /** Personal discount in percent, set by the panel admin. */
  discount: number
}

export interface Coupon {
  code: string
  name: string
  fixed: boolean
  value: number
}

/** What the MonthCycle panel plugin says about a purchase: a warning to confirm, and credit for the old plan. */
export interface Preview {
  message: string | null
  credit: number
}

export interface PaymentMethod {
  id: number
  name: string
  feePercent: number
  feeFixed: number
}

export interface Order {
  tradeNo: string
  status: number
  planName: string
  /** Null for a traffic reset. */
  period: Period | null
  /** Still to be paid, after coupon, credit and balance. */
  due: number
  balanceUsed: number
  /** Unix seconds. */
  createdAt: number
}

export type Checkout =
  | { type: 'paid' }
  | { type: 'qr'; content: string }
  | { type: 'page'; url: string }

/** The price breakdown, in the order the panel applies it when the order is created. */
export interface Quote {
  price: number
  couponOff: number
  discountOff: number
  creditUsed: number
  creditLeft: number
  balanceUsed: number
  due: number
}

export const isUnpaid = (order: Order) => order.status === ORDER_UNPAID

export const hasActivePlan = (account: Account, now = Date.now()) =>
  account.planId > 0 &&
  (account.expiredAt <= 0 || account.expiredAt * 1000 > now)

/** Percent saved per month against paying monthly; 0 when it is not worth mentioning. */
export const savedPercent = (plan: Plan, period: Period) => {
  const monthly = plan.prices[PERIODS[0].key] ?? 0
  const price = plan.prices[period.key]
  if (monthly <= 0 || price === undefined || period.months <= 1) return 0
  const saved = Math.round((1 - price / (monthly * period.months)) * 100)
  return saved >= 3 ? saved : 0
}

export const methodFee = (method: PaymentMethod, amount: number) =>
  Math.round((amount * method.feePercent) / 100 + method.feeFixed)

export const quote = (
  price: number,
  coupon: Coupon | null,
  discountPercent: number,
  credit: number,
  balance: number,
): Quote => {
  const couponOff = !coupon
    ? 0
    : Math.min(
        coupon.fixed ? coupon.value : Math.floor((price * coupon.value) / 100),
        price,
      )
  const discountOff = Math.min(
    Math.floor((price * Math.max(discountPercent, 0)) / 100),
    price - couponOff,
  )
  const total = price - couponOff - discountOff
  const creditUsed = Math.min(Math.max(credit, 0), total)
  const balanceUsed = Math.min(Math.max(balance, 0), total - creditUsed)
  return {
    price,
    couponOff,
    discountOff,
    creditUsed,
    creditLeft: Math.max(credit, 0) - creditUsed,
    balanceUsed,
    due: total - creditUsed - balanceUsed,
  }
}

export const money = (cents: number) =>
  cents % 100 === 0 ? `¥${cents / 100}` : `¥${(cents / 100).toFixed(2)}`

// ---- Reading

export const fetchAccount = async (token: string): Promise<Account> => {
  const data = requireObject(await ask('/api/v1/user/info', { token }))
  return {
    balance: toInt(data.balance),
    planId: toInt(data.plan_id),
    expiredAt: toInt(data.expired_at),
    discount: toInt(data.discount),
  }
}

export const fetchPlans = async (token: string) =>
  requireObjects(await ask('/api/v1/user/plan/fetch', { token })).map(parsePlan)

/** Also finds a plan that is no longer listed but can still be renewed by its subscribers. */
export const fetchPlan = async (token: string, id: number) =>
  parsePlan(
    requireObject(await ask(`/api/v1/user/plan/fetch?id=${id}`, { token })),
  )

export const fetchPaymentMethods = async (
  token: string,
): Promise<PaymentMethod[]> =>
  requireObjects(
    await ask('/api/v1/user/order/getPaymentMethod', { token }),
  ).map((item) => ({
    id: toInt(item.id),
    name: String(item.name ?? ''),
    feePercent: toNumber(item.handling_fee_percent),
    feeFixed: Math.round(toNumber(item.handling_fee_fixed)),
  }))

/** Newest first. */
export const fetchOrders = async (token: string) =>
  requireObjects(await ask('/api/v1/user/order/fetch', { token })).map(
    parseOrder,
  )

/** Orders that are unpaid or still being opened; the panel accepts no new order next to them. */
export const fetchUnfinishedOrders = async (token: string) =>
  (await fetchOrders(token)).filter(
    ({ status }) => status === ORDER_UNPAID || status === ORDER_PROCESSING,
  )

export const fetchOrder = async (token: string, tradeNo: string) =>
  parseOrder(
    requireObject(
      await ask(
        `/api/v1/user/order/detail?trade_no=${encodeURIComponent(tradeNo)}`,
        { token },
      ),
    ),
  )

export const fetchOrderStatus = async (token: string, tradeNo: string) => {
  const root = await ask(
    `/api/v1/user/order/check?trade_no=${encodeURIComponent(tradeNo)}`,
    { token },
  )
  const status = toInt(root?.data, -1)
  if (status < 0) throw failure(root)
  return status
}

/** Null when the plugin is not installed or doesn't answer; buying works without it. */
export const fetchPreview = async (
  token: string,
  planId: number,
  period: Period,
): Promise<Preview | null> => {
  const path = `/api/v1/month-cycle/preview?plan_id=${planId}&period=${period.key}`
  try {
    const data = requireObject(await askActiveDomain(path, token))
    return {
      message:
        typeof data.message === 'string' && data.message.trim()
          ? data.message
          : null,
      credit: toInt(data.credit),
    }
  } catch {
    return null
  }
}

// ---- Changing

export const checkCoupon = async (
  token: string,
  code: string,
  planId: number,
  period: Period,
): Promise<Coupon> => {
  const data = requireObject(
    await postToPanel('/api/v1/user/coupon/check', token, {
      code,
      plan_id: String(planId),
      period: period.key,
    }),
  )
  return {
    code,
    name: typeof data.name === 'string' && data.name.trim() ? data.name : code,
    fixed: toInt(data.type) === 1,
    value: toInt(data.value),
  }
}

/** Returns the rewards of the card; `balance` is what was added to the account. */
export const redeemGiftCard = async (
  token: string,
  code: string,
): Promise<{ balance: number; hasPlan: boolean }> => {
  const { rewards } = requireObject(
    await postToPanel('/api/v1/user/gift-card/redeem', token, { code }),
  )
  return {
    balance: toInt(rewards?.balance),
    hasPlan: rewards?.plan_id !== undefined && rewards.plan_id !== null,
  }
}

/** Signs out the account's other devices; this one stays signed in. */
export const changePassword = async (
  token: string,
  oldPassword: string,
  newPassword: string,
) => {
  await postToPanel('/api/v1/user/changePassword', token, {
    old_password: oldPassword,
    new_password: newPassword,
  })
}

/** Gives the account a new subscription link and new node credentials; the old ones stop working. */
export const resetSubscription = async (token: string) => {
  const root = await askActiveDomain('/api/v1/user/resetSecurity', token)
  if (typeof root?.data !== 'string' || !root.data) throw failure(root)
}

/** Creates the order (the panel deducts the balance right here) and returns its number. */
export const createOrder = async (
  token: string,
  planId: number,
  period: Period,
  couponCode: string | null,
) => {
  const root = await postToPanel('/api/v1/user/order/save', token, {
    plan_id: String(planId),
    period: period.key,
    ...(couponCode ? { coupon_code: couponCode } : {}),
  })
  if (typeof root?.data !== 'string' || !root.data) throw failure(root)
  return root.data
}

/** Pays an order; `methodId` is ignored by the panel when nothing is left to pay. */
export const checkout = async (
  token: string,
  tradeNo: string,
  methodId: number,
): Promise<Checkout> => {
  const root = await postToPanel('/api/v1/user/order/checkout', token, {
    trade_no: tradeNo,
    method: String(methodId),
  })
  if (root?.data === true) return { type: 'paid' }
  const content = typeof root?.data === 'string' ? root.data.trim() : ''
  const type = toInt(root?.type, -1)
  if (!content || (type !== 0 && type !== 1)) throw failure(root)
  return type === 0 ? { type: 'qr', content } : { type: 'page', url: content }
}

/** Balance already deducted for the order goes back to the account. */
export const cancelOrder = async (token: string, tradeNo: string) => {
  const root = await postToPanel('/api/v1/user/order/cancel', token, {
    trade_no: tradeNo,
  })
  if (root?.data !== true) throw failure(root)
}

// ---- Parsing

export const parsePlan = (json: Record<string, any>): Plan => {
  const prices: Plan['prices'] = {}
  for (const period of PERIODS) {
    const price = toNumber(json[period.key], -1)
    if (price >= 0) prices[period.key] = Math.round(price)
  }
  return {
    id: toInt(json.id),
    name: String(json.name ?? ''),
    features:
      typeof json.content === 'string'
        ? parseFeatures(json.content).filter((it) => !onlyOpensGiftShop(it))
        : [],
    trafficGb: toInt(json.transfer_enable),
    speedLimit: toInt(json.speed_limit),
    deviceLimit: toInt(json.device_limit),
    prices,
    // Free slots, null without a limit, or a "sold out" text.
    soldOut:
      json.capacity_limit !== null &&
      json.capacity_limit !== undefined &&
      toInt(json.capacity_limit) <= 0,
    renewable: json.renew !== false,
  }
}

export const parseOrder = (json: Record<string, any>): Order => ({
  tradeNo: String(json.trade_no ?? ''),
  status: toInt(json.status),
  planName: String(json.plan?.name ?? ''),
  period: periodOf(json.period),
  due: toInt(json.total_amount),
  balanceUsed: toInt(json.balance_amount),
  createdAt: toInt(json.created_at),
})

/** The plan description line by line: the panel stores Markdown, HTML or a JSON feature list. */
export const parseFeatures = (content: string): Feature[] => {
  const text = content.trim()
  if (/^\[\s*[{"][\s\S]*\]$/.test(text)) {
    try {
      const items: unknown[] = JSON.parse(text)
      return items
        .map((item: any) => {
          if (typeof item !== 'object') return String(item ?? '')
          return item?.support === false ? '' : String(item?.feature ?? '')
        })
        .map((item) => item.trim())
        .filter(Boolean)
        .map(parseFeature)
        .slice(0, MAX_FEATURES)
    } catch {
      // not a list after all
    }
  }
  return text
    .replace(
      /<a\s[^>]*?href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi,
      '[$2]($1)',
    )
    .replace(/<br\s*\/?>|<\/(p|li|div|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .split(/\r\n|\n|\r/)
    .map((line) =>
      parseFeature(
        line
          .trim()
          .replace(/^(#+|[-*+]|>|\d+\.)\s+/, '')
          .trim(),
      ),
    )
    .filter((feature) => /[^\-*_=|: ]/.test(feature.text))
    .slice(0, MAX_FEATURES)
}

/** Takes the Markdown out of one line and remembers where its web links are. */
const parseFeature = (line: string): Feature => {
  let text = ''
  const links: FeatureLink[] = []
  const append = (part: string) => {
    text += part.replace(/\*\*|__|`/g, '')
  }
  let from = 0
  for (const match of line.matchAll(/\[([^\]]+)\]\(\s*([^)\s]*)[^)]*\)/g)) {
    const [whole, label, url] = match
    append(line.slice(from, match.index))
    const start = text.length
    append(label)
    if (/^https?:\/\/.+/i.test(url))
      links.push({ start, end: text.length, url })
    from = match.index + whole.length
  }
  append(line.slice(from))
  return { text, links }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

export const isGiftShopUrl = (url: string) =>
  hostOf(url) === hostOf(SHOP_BASE_URL)

/** A line like "buy gift cards here" is for the website; the app buys them where they are needed. */
const onlyOpensGiftShop = ({ text, links }: Feature) =>
  links.length > 0 &&
  links.every(({ url }) => isGiftShopUrl(url)) &&
  ![...text.matchAll(/[\p{L}\p{Nd}]/gu)].some(
    ({ index }) =>
      !links.some(({ start, end }) => index >= start && index < end),
  )
