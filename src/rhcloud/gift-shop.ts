import { requireObject, requireObjects, requireText, toInt } from './json'
import { askShop, postToShop } from './request'

/*
 * Buying gift cards from the shop (Card-issuance), ported from RHCloud-box (Android)
 * RHCloudGiftShop.kt. Names, prices, currencies and payment methods all come from the shop, so what
 * is changed there shows up here without an update.
 */

export const GIFT_PENDING = 'pending'
export const GIFT_FULFILLED = 'fulfilled'
export const GIFT_EXPIRED = 'expired'
/** Paid, but the shop could not deliver: someone has to look at it. */
export const GIFT_ABNORMAL = 'abnormal'

const PRODUCTS_PATH = '/api/app/products'
const ORDERS_PATH = '/api/app/orders'

// Without characters that are easily mixed up: the user may have to type it on the website.
const PASSWORD_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'
const PASSWORD_LENGTH = 10
const FACE_VALUE =
  /(\d+(?:\.\d{1,2})?)\s*(?:元|¥|￥|CNY|RMB)|[¥￥]\s*(\d+(?:\.\d{1,2})?)/

export interface GiftMethod {
  code: string
  name: string
}

export interface GiftProduct {
  id: number
  name: string
  /** Ready to show, currency included. */
  price: string
  inStock: boolean
  /** Empty when no payment method of the shop takes this product's currency. */
  methods: GiftMethod[]
}

/** The amount tells the order apart, so it must be exact. */
export type GiftPay =
  | {
      type: 'usdt'
      network: string
      networkName: string
      address: string
      amount: string
    }
  | { type: 'page'; url: string }

export interface GiftOrder {
  orderNo: string
  productName: string
  status: string
  secondsLeft: number
  /** Only while the order waits for its payment. */
  pay: GiftPay | null
  /** Only once it is paid. */
  codes: string[]
}

/**
 * What it takes to get back to an order after the app was closed. `email` is both the panel account
 * that gets the card and, with `password`, the way to find the order on the shop's website.
 */
export interface SavedGiftOrder {
  email: string
  orderNo: string
  token: string
  password: string
  createdAt: number
}

export const isBuyable = ({ inStock, methods }: GiftProduct) =>
  inStock && methods.length > 0

/** What the card adds to the balance in cents, as far as its name says so ("礼品卡 25 元"). */
export const faceValue = ({ name }: GiftProduct) => {
  const match = FACE_VALUE.exec(name)
  return match ? Math.round(Number(match[1] ?? match[2]) * 100) : null
}

/** The smallest card that covers `needCents` by itself. */
export const suggestCard = (products: GiftProduct[], needCents: number) => {
  if (needCents <= 0) return null
  const enough = products.filter(
    (product) => isBuyable(product) && (faceValue(product) ?? 0) >= needCents,
  )
  return enough.length === 0
    ? null
    : enough.reduce((a, b) =>
        (faceValue(b) ?? 0) < (faceValue(a) ?? 0) ? b : a,
      )
}

export const fetchProducts = async () =>
  parseProducts(await askShop(PRODUCTS_PATH))

export const createGiftOrder = async (
  product: GiftProduct,
  method: GiftMethod,
  email: string,
): Promise<{ saved: SavedGiftOrder; order: GiftOrder }> => {
  const password = newPassword()
  const root = await postToShop(
    ORDERS_PATH,
    {
      product_id: String(product.id),
      payment_provider: method.code,
      contact: email,
      query_password: password,
    },
    PRODUCTS_PATH,
  )
  const data = requireObject(root)
  const order = parseGiftOrder(data)
  const saved = {
    email,
    orderNo: order.orderNo,
    token: requireText(data.token),
    password,
    createdAt: Date.now(),
  }
  return { saved, order }
}

export const fetchGiftOrder = async (saved: SavedGiftOrder) =>
  parseGiftOrder(
    requireObject(
      await askShop(`${ORDERS_PATH}/${encodeURIComponent(saved.orderNo)}`, {
        'X-Order-Token': saved.token,
      }),
    ),
  )

// ---- Parsing

export const parseProducts = (root: any): GiftProduct[] =>
  requireObjects(root).map((item) => ({
    id: toInt(item.id),
    name: requireText(item.name),
    price: requireText(item.price),
    inStock: item.in_stock === true,
    methods: (Array.isArray(item.methods) ? item.methods : []).map(
      (method: any) => ({
        code: requireText(method?.code),
        name: requireText(method?.name),
      }),
    ),
  }))

const parsePay = (pay: any): GiftPay | null => {
  if (pay?.type === 'usdt')
    return {
      type: 'usdt',
      network: requireText(pay.network),
      networkName: requireText(pay.network_name),
      address: requireText(pay.address),
      amount: requireText(pay.amount),
    }
  if (pay?.type === 'page') return { type: 'page', url: requireText(pay.url) }
  return null
}

export const parseGiftOrder = (data: Record<string, any>): GiftOrder => {
  const status = requireText(data.status)
  const codes = (Array.isArray(data.codes) ? data.codes : [])
    .map((code: unknown) => String(code ?? '').trim())
    .filter(Boolean)
  return {
    orderNo: requireText(data.order_no),
    productName: String(data.product_name ?? ''),
    // Delivered without a code: nothing to redeem, so the order must not be dropped as done.
    status:
      status === GIFT_FULFILLED && codes.length === 0 ? GIFT_ABNORMAL : status,
    secondsLeft: toInt(data.seconds_left),
    pay: parsePay(data.pay),
    codes,
  }
}

/** Null when it isn't a complete order. */
export const parseSavedGiftOrder = (value: unknown): SavedGiftOrder | null => {
  const saved = value as SavedGiftOrder | null
  return saved &&
    typeof saved === 'object' &&
    [saved.email, saved.orderNo, saved.token, saved.password].every(
      (part) => typeof part === 'string' && part,
    ) &&
    Number.isFinite(saved.createdAt)
    ? saved
    : null
}

export const newPassword = () =>
  [...crypto.getRandomValues(new Uint32Array(PASSWORD_LENGTH))]
    .map((n) => PASSWORD_CHARS[n % PASSWORD_CHARS.length])
    .join('')
