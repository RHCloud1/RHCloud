import { showNotice } from '@/services/notice-service'

import { loadAccount } from './account-model'
import { UnconfirmedError } from './api'
import { describeError, notifyError, resync } from './cloud-state'
import {
  createGiftOrder,
  fetchGiftOrder,
  fetchProducts,
  GIFT_ABNORMAL,
  GIFT_EXPIRED,
  GIFT_FULFILLED,
  GIFT_PENDING,
  isBuyable,
  parseSavedGiftOrder,
  suggestCard,
  type GiftMethod,
  type GiftOrder,
  type GiftProduct,
  type SavedGiftOrder,
} from './gift-shop'
import { createState } from './state'
import { storage } from './storage'
import { money, redeemGiftCard } from './store'
import { loadStore, orderWithGiftCard } from './store-model'
import { withFreshToken } from './sync'

const POLL_MS = 5000
const SLOW_POLL_MS = 30_000
const BACKGROUND_LIMIT_MS = 60 * 60 * 1000
const FORGET_MS = 24 * 60 * 60 * 1000

export type GiftStep =
  | { type: 'loading' }
  | { type: 'failed'; message: string }
  | {
      type: 'pick'
      products: GiftProduct[]
      product: GiftProduct | null
      method: GiftMethod | null
      ordering: boolean
    }
  | {
      type: 'waiting'
      saved: SavedGiftOrder
      /** Null until the shop has answered. */
      order: GiftOrder | null
      /** On the clock of performance.now(), which doesn't jump. */
      deadline: number
      error: string
    }
  | { type: 'redeeming' }
  | { type: 'done'; message: string }
  /** Paid, but the card could not be redeemed: the user gets the codes. */
  | { type: 'codes'; codes: string[]; message: string }

interface GiftState {
  open: boolean
  /** What the balance lacks for the purchase at hand, 0 if there is none. */
  need: number
  /** Bought for the purchase set up in the checkout dialog, which then goes on by itself. */
  forPurchase: boolean
  step: GiftStep
}

const initial: GiftState = {
  open: false,
  need: 0,
  forPurchase: false,
  step: { type: 'loading' },
}

/**
 * Buying one gift card: pick it, pay, and its code is redeemed for the signed-in account. That goes
 * on when the dialog is closed, and the order is saved as soon as it exists, so a payment is not
 * lost when the app is closed while paying either.
 */
export const giftState = createState<GiftState>(initial)

/** Changes with every new thing to do; whatever was running before then stops. */
let run = 0
const setStep = (step: GiftStep) => giftState.set({ step })
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const resetGift = () => {
  run += 1
  giftState.set(initial)
}

export const openGiftCard = (need = 0, forPurchase = false) => {
  const { step, open } = giftState.get()
  if (open) return
  giftState.set({ open: true, need, forPurchase })
  // Goes on with what is under way, and otherwise starts over.
  if (step.type === 'waiting') void follow(step, true)
  else if (step.type !== 'redeeming' && step.type !== 'codes')
    void loadGiftCards()
}

export const closeGiftCard = () => {
  const { step } = giftState.get()
  if (step.type === 'redeeming' || (step.type === 'pick' && step.ordering))
    return
  giftState.set({ open: false })
}

/**
 * The order this account still has open; the shop recognises payments that arrive some hours late,
 * so it is only forgotten after a day.
 */
const findSavedOrder = async () => {
  const saved = parseSavedGiftOrder(storage.giftOrder)
  const email = storage.session?.email
  if (!saved || saved.email.toLowerCase() !== email?.toLowerCase()) return null
  if (Date.now() - saved.createdAt > FORGET_MS) {
    const status = await fetchGiftOrder(saved).then(
      (order) => order.status,
      () => GIFT_PENDING,
    )
    if (status === GIFT_EXPIRED) {
      if (storage.giftOrder?.orderNo === saved.orderNo) storage.giftOrder = null
      return null
    }
  }
  return saved
}

/** Goes on in the background with an order that was being paid when the app was closed. */
export const resumeGiftOrder = async () => {
  if (giftState.get().step.type !== 'loading') return
  const current = run
  const saved = await findSavedOrder()
  if (saved && current === run) void follow(waiting(saved, null), true)
}

export const loadGiftCards = async () => {
  run += 1
  const current = run
  setStep({ type: 'loading' })
  const saved = await findSavedOrder()
  if (current !== run) return
  if (saved) {
    void follow(waiting(saved, null), true)
    return
  }
  let step: GiftStep
  try {
    const products = await fetchProducts()
    const product =
      suggestCard(products, giftState.get().need) ??
      products.find(isBuyable) ??
      null
    step = {
      type: 'pick',
      products,
      product,
      method: product?.methods.at(0) ?? null,
      ordering: false,
    }
  } catch (error) {
    step = { type: 'failed', message: describeError(error) }
  }
  if (current === run) setStep(step)
}

export const chooseProduct = (product: GiftProduct) => {
  const { step } = giftState.get()
  if (step.type !== 'pick' || step.ordering) return
  // Keeps the network when the other card can be paid the same way.
  const method =
    product.methods.find(({ code }) => code === step.method?.code) ??
    product.methods.at(0) ??
    null
  setStep({ ...step, product, method })
}

export const chooseGiftMethod = (method: GiftMethod) => {
  const { step } = giftState.get()
  if (step.type === 'pick' && !step.ordering) setStep({ ...step, method })
}

export const orderGiftCard = async () => {
  const { step } = giftState.get()
  if (step.type !== 'pick' || step.ordering || !step.product || !step.method)
    return
  const email = storage.session?.email
  if (!email) return
  run += 1
  const current = run
  setStep({ ...step, ordering: true })
  try {
    const { saved, order } = await createGiftOrder(
      step.product,
      step.method,
      email,
    )
    storage.giftOrder = saved
    if (current === run) void follow(waiting(saved, order), false)
  } catch (error) {
    if (current !== run) return
    notifyError(error)
    setStep({ ...step, ordering: false })
  }
}

/** The user says the order isn't paid, or has seen the codes that could not be redeemed. */
export const discardGiftOrder = () => {
  storage.giftOrder = null
  void loadGiftCards()
}

export const finishCodes = () => {
  storage.giftOrder = null
  run += 1
  giftState.set({ open: false, step: { type: 'loading' } })
}

const waiting = (
  saved: SavedGiftOrder,
  order: GiftOrder | null,
): Extract<GiftStep, { type: 'waiting' }> => ({
  type: 'waiting',
  saved,
  order,
  deadline: performance.now() + (order?.secondsLeft ?? 0) * 1000,
  error: '',
})

const follow = async (
  start: Extract<GiftStep, { type: 'waiting' }>,
  askNow: boolean,
) => {
  run += 1
  const current = run
  setStep(start)
  let shown = start
  const startedAt = performance.now()
  if (!askNow) await pause(POLL_MS)
  while (current === run) {
    try {
      const order = await fetchGiftOrder(start.saved)
      if (current !== run) return
      if (order.status === GIFT_FULFILLED) {
        void redeem(order.codes)
        return
      }
      shown = waiting(start.saved, order)
    } catch (error) {
      if (current !== run) return
      // Keeps the countdown: address and amount stay valid while the network is away.
      shown = { ...shown, error: describeError(error) }
    }
    setStep(shown)
    const status = shown.order?.status ?? GIFT_PENDING
    const { open } = giftState.get()
    if (!open) {
      // Paid, but someone has to look at it: the user should know.
      if (status === GIFT_ABNORMAL) giftState.set({ open: true })
      // Opening the dialog again takes it up from here.
      else if (
        status !== GIFT_PENDING ||
        performance.now() - startedAt > BACKGROUND_LIMIT_MS
      )
        return
    }
    await pause(open && status === GIFT_PENDING ? POLL_MS : SLOW_POLL_MS)
  }
}

export const redeemAgain = () => {
  const { step } = giftState.get()
  if (step.type === 'codes') void redeem(step.codes)
}

/** Redeems the codes one by one, each exactly once. */
const redeem = async (codes: string[]) => {
  run += 1
  const current = run
  setStep({ type: 'redeeming' })
  const failed: string[] = []
  let error = ''
  let count = 0
  let added = 0
  let sync = false
  for (const [index, code] of codes.entries()) {
    // Signed out meanwhile: the other codes must not end up on the next account.
    if (current !== run) return
    try {
      const rewards = await withFreshToken((token) =>
        redeemGiftCard(token, code),
      )
      count += 1
      added += rewards.balance
      // Cards can also carry a plan, days or traffic.
      sync ||= rewards.hasPlan
    } catch (reason) {
      if (current !== run) return
      error ||= describeError(reason)
      if (reason instanceof UnconfirmedError) {
        // The connection is bad: stop, and keep the codes not sent yet.
        failed.push(...codes.slice(index))
        break
      }
      failed.push(code)
    }
  }
  if (failed.length === 0) storage.giftOrder = null
  if (sync) void resync()
  if (current !== run) return
  const message = [
    count > 0 && added > 0
      ? `成功兑换 ${count} 张，余额增加 ${money(added)}`
      : count > 0
        ? '兑换成功'
        : '',
    error,
  ]
    .filter(Boolean)
    .join('\n')
  if (failed.length > 0) {
    // Also when the dialog was closed: the user needs these.
    giftState.set({
      open: true,
      step: { type: 'codes', codes: failed, message },
    })
    return
  }
  void loadAccount()
  const { open, forPurchase } = giftState.get()
  if (open && !forPurchase) {
    setStep({ type: 'done', message })
    void loadStore()
    return
  }
  showNotice.success(message, 8000)
  giftState.set({ open: false, step: { type: 'loading' } })
  // The checkout dialog underneath goes on by itself, unless the user has turned away from it.
  if (open) orderWithGiftCard()
  else void loadStore()
}
