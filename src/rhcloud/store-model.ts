import { showNotice } from '@/services/notice-service'
import { openExternalUrl } from '@/utils/open-external-url'

import { UnconfirmedError } from './api'
import { describeError, notifyError, resync } from './cloud-state'
import { createReloader, createState } from './state'
import {
  cancelOrder,
  checkCoupon,
  checkout,
  createOrder,
  fetchAccount,
  fetchOrder,
  fetchOrderStatus,
  fetchPaymentMethods,
  fetchPlan,
  fetchPlans,
  fetchPreview,
  fetchUnfinishedOrders,
  hasActivePlan,
  isUnpaid,
  ORDER_CANCELLED,
  ORDER_COMPLETED,
  ORDER_DISCOUNTED,
  quote,
  type Account,
  type Coupon,
  type Order,
  type PaymentMethod,
  type Period,
  type Plan,
} from './store'
import { withFreshToken } from './sync'

const OPENING_CHECKS = 20
const OPENING_INTERVAL_MS = 1500
const WATCH_INTERVAL_MS = 5000
const WATCH_LIMIT_MS = 30 * 60 * 1000

export interface Catalog {
  plans: Plan[]
  account: Account
  /** Null when they could not be loaded; empty when the panel offers no online payment. */
  methods: PaymentMethod[] | null
  /** Unfinished ones, newest first. */
  orders: Order[]
}

/** The purchase being set up in the checkout dialog. */
export interface Draft {
  plan: Plan
  period: Period
  /** False until the panel said what this purchase does to the current plan. */
  ready: boolean
  warning: string | null
  credit: number
  coupon: Coupon | null
  methodId: number | null
}

export type Stage =
  | { type: 'idle' }
  | { type: 'working'; text: string }
  /** A code to scan; it closes when the order is paid. */
  | { type: 'qr'; content: string }
  | { type: 'done' }
  /** Paid, but the panel is taking its time to open the plan. */
  | { type: 'late' }
  | { type: 'failed'; message: string }

interface StoreState {
  catalog: Catalog | null
  loading: boolean
  loadError: string
  draft: Draft | null
  stage: Stage
  checkingCoupon: boolean
}

const initial: StoreState = {
  catalog: null,
  loading: false,
  loadError: '',
  draft: null,
  stage: { type: 'idle' },
  checkingCoupon: false,
}

/**
 * State of the store. Everything runs here and not in a component, so leaving the page or closing
 * the checkout never interrupts an order half way.
 */
export const storeState = createState<StoreState>(initial)

/** Changes on every sign-out: what is still running then belongs to someone else. */
let account = 0
let watching: AbortController | null = null
let watchedOrder = ''
/** Set while a gift card is bought for the drafted purchase: the unfinished orders it may replace. */
let agreedOrders: Set<string> | null = null

const isWorking = () => storeState.get().stage.type === 'working'
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const resetStore = () => {
  account += 1
  watching?.abort()
  agreedOrders = null
  storeState.set(initial)
}

export const loadStore = createReloader(async () => {
  const owner = account
  storeState.set({ loading: true })
  try {
    const catalog = await fetchCatalog()
    if (owner !== account) return false
    storeState.set({ catalog, loadError: '', loading: false })
    const order = catalog.orders.at(0)
    if (order) void watch(order.tradeNo)
    return catalog.methods !== null
  } catch (error) {
    if (owner !== account) return false
    storeState.set({ loadError: describeError(error), loading: false })
    return false
  }
})

const fetchCatalog = async (): Promise<Catalog> => {
  // First and alone: it settles the token and the way to the panel for the requests that run side by side.
  const user = await withFreshToken(fetchAccount)
  return withFreshToken(async (token) => {
    const methods = fetchPaymentMethods(token).catch(() => null)
    const orders = fetchUnfinishedOrders(token).catch(() => [])
    const listed = await fetchPlans(token)
    // A plan that is no longer sold can still be renewed by its subscribers.
    const own =
      user.planId > 0 && !listed.some(({ id }) => id === user.planId)
        ? await fetchPlan(token, user.planId).catch(() => null)
        : null
    return {
      plans: own ? [own, ...listed] : listed,
      account: user,
      methods: await methods,
      orders: await orders,
    }
  })
}

// ---- Checkout dialog

export const selectPlan = async (plan: Plan, period: Period) => {
  storeState.set({
    draft: {
      plan,
      period,
      ready: false,
      warning: null,
      credit: 0,
      coupon: null,
      methodId: null,
    },
  })
  const preview = await withFreshToken((token) =>
    fetchPreview(token, plan.id, period),
  ).catch(() => null)
  const { draft, catalog } = storeState.get()
  if (draft?.plan !== plan || draft.period !== period) return
  const replacesPlan =
    catalog !== null &&
    hasActivePlan(catalog.account) &&
    catalog.account.planId !== plan.id
  storeState.set({
    draft: {
      ...draft,
      ready: true,
      warning:
        preview?.message ??
        (replacesPlan
          ? '更换套餐会覆盖当前套餐，并从现在开始重新计算时间。'
          : null),
      credit: preview?.credit ?? 0,
    },
  })
}

export const closeCheckout = () => {
  if (!isWorking()) storeState.set({ draft: null })
}

/** Includes the balance held by unpaid orders: they are cancelled, and it is returned, before ordering. */
export const spendableBalance = ({ account: user, orders }: Catalog) =>
  orders
    .filter(isUnpaid)
    .reduce((sum, order) => sum + order.balanceUsed, user.balance)

export const draftQuote = (draft: Draft, catalog: Catalog) => {
  const price = draft.plan.prices[draft.period.key]
  return price === undefined
    ? null
    : quote(
        price,
        draft.coupon,
        catalog.account.discount,
        draft.credit,
        spendableBalance(catalog),
      )
}

/** The chosen payment method, by default the first one; null when there is none. */
export const draftMethodId = (draft: Draft, catalog: Catalog) =>
  draft.methodId ?? catalog.methods?.at(0)?.id ?? null

export const chooseMethod = (methodId: number) => {
  const { draft } = storeState.get()
  if (draft) storeState.set({ draft: { ...draft, methodId } })
}

export const applyCoupon = async (code: string) => {
  const { draft, checkingCoupon } = storeState.get()
  if (!draft || !code || checkingCoupon) return
  const owner = account
  storeState.set({ checkingCoupon: true })
  let coupon: Coupon | null = null
  try {
    coupon = await withFreshToken((token) =>
      checkCoupon(token, code, draft.plan.id, draft.period),
    )
  } catch (error) {
    if (owner === account) notifyError(error)
  }
  if (owner !== account) return
  const current = storeState.get().draft
  storeState.set({
    checkingCoupon: false,
    ...(current?.plan === draft.plan && current.period === draft.period
      ? { draft: { ...current, coupon } }
      : {}),
  })
}

// ---- Orders

/** Creates and pays the drafted order, after cancelling `replace`, which the user agreed to. */
export const orderDraft = (replace: Order[]) => {
  const { draft, catalog } = storeState.get()
  const price = draft && catalog && draftQuote(draft, catalog)
  if (!price) return
  const methodId = price.due > 0 ? draftMethodId(draft, catalog) : null
  if (price.due > 0 && methodId === null) return
  void perform('正在下单…', () => place(draft, methodId, replace))
}

/** The user confirmed the drafted purchase, `replace` included, and now buys a gift card for it. */
export const waitForGiftCard = (replace: Order[]) => {
  agreedOrders = new Set(replace.map(({ tradeNo }) => tradeNo))
}

/** The gift card is on the account: goes on with the confirmed purchase, once and only if nothing else changed. */
export const orderWithGiftCard = () => {
  const agreed = agreedOrders
  agreedOrders = null
  const { draft } = storeState.get()
  if (!agreed || !draft) {
    void loadStore()
    return
  }
  void perform('正在下单…', async () => {
    const owner = account
    const fresh = await fetchCatalog()
    if (owner !== account) return { type: 'idle' }
    storeState.set({ catalog: fresh })
    const covered = draftQuote(draft, fresh)?.due === 0
    const expected = fresh.orders.every(
      (order) => isUnpaid(order) && agreed.has(order.tradeNo),
    )
    if (covered && expected) return place(draft, null, fresh.orders)
    showNotice.info('礼品卡已充进余额，还没有开通。请核对金额后继续。', 8000)
    return { type: 'idle' }
  })
}

const place = async (
  draft: Draft,
  methodId: number | null,
  replace: Order[],
): Promise<Stage> => {
  for (const { tradeNo } of replace)
    await withFreshToken((token) => cancelOrder(token, tradeNo))
  const tradeNo = await withFreshToken((token) =>
    createOrder(token, draft.plan.id, draft.period, draft.coupon?.code ?? null),
  )
  const created = await withFreshToken((token) => fetchOrder(token, tradeNo))
  if (created.due > 0 && methodId === null) {
    // The balance or the price changed meanwhile: don't leave an order nobody can pay.
    await withFreshToken((token) => cancelOrder(token, tradeNo))
    return {
      type: 'failed',
      message: '金额有变化，这笔订单已自动取消。请核对后重新下单。',
    }
  }
  return pay(created, methodId)
}

/** Pays an order created earlier. */
export const resumeOrder = (order: Order, methodId: number | null) =>
  void perform('正在处理…', () => pay(order, methodId))

export const cancelUnpaidOrder = (order: Order) =>
  void perform('正在取消…', async () => {
    await withFreshToken((token) => cancelOrder(token, order.tradeNo))
    return { type: 'idle' }
  })

/** The user has seen the outcome of an order. */
export const finishStage = () => {
  if (!isWorking()) storeState.set({ stage: { type: 'idle' } })
}

const perform = async (text: string, run: () => Promise<Stage>) => {
  if (isWorking()) return
  const owner = account
  storeState.set({ stage: { type: 'working', text } })
  let stage: Stage
  try {
    stage = await run()
  } catch (error) {
    if (owner !== account) return
    stage = { type: 'failed', message: describeError(error) }
  }
  if (owner !== account) return
  if (stage.type === 'done') {
    watching?.abort()
    void resync()
  }
  // Failed orders keep the dialog open, so that the user can correct something.
  storeState.set({
    stage,
    ...(stage.type === 'idle' || stage.type === 'failed'
      ? {}
      : { draft: null }),
  })
  // Shows what is left of the order: gone, waiting for payment, or being opened.
  void loadStore()
}

const pay = async (order: Order, methodId: number | null): Promise<Stage> => {
  let result
  try {
    result = await withFreshToken((token) =>
      checkout(token, order.tradeNo, methodId ?? 0),
    )
  } catch (error) {
    // Paying from the balance may have gone through; the order status tells.
    if (!(error instanceof UnconfirmedError) || order.due > 0) throw error
    result = { type: 'paid' } as const
  }
  if (result.type === 'paid') return awaitOpening(order.tradeNo)
  if (result.type === 'qr') return result
  await openExternalUrl(result.url)
  storeState.set({ draft: null })
  showNotice.info('支付页面已在浏览器打开，付款后会自动开通。', 8000)
  return { type: 'idle' }
}

const fetchStatus = (tradeNo: string) =>
  withFreshToken((token) => fetchOrderStatus(token, tradeNo)).catch(() => null)

const isOpened = (status: number | null) =>
  status === ORDER_COMPLETED || status === ORDER_DISCOUNTED

const awaitOpening = async (tradeNo: string): Promise<Stage> => {
  for (let check = 0; check < OPENING_CHECKS; check += 1) {
    const status = await fetchStatus(tradeNo)
    if (isOpened(status)) return { type: 'done' }
    if (status === ORDER_CANCELLED)
      return { type: 'failed', message: '订单已取消' }
    await pause(OPENING_INTERVAL_MS)
  }
  return { type: 'late' }
}

/** Follows an unfinished order for a while, so that a payment made in the browser is noticed. */
const watch = async (tradeNo: string) => {
  if (watchedOrder === tradeNo && watching && !watching.signal.aborted) return
  watching?.abort()
  const watcher = new AbortController()
  watching = watcher
  watchedOrder = tradeNo
  const until = Date.now() + WATCH_LIMIT_MS
  while (Date.now() < until) {
    await pause(WATCH_INTERVAL_MS)
    if (watcher.signal.aborted) return
    // An action on the order is running and reports by itself.
    if (isWorking()) continue
    const status = await fetchStatus(tradeNo)
    if (watcher.signal.aborted) return
    if (isWorking()) continue
    const opened = isOpened(status)
    if (!opened && status !== ORDER_CANCELLED) continue
    watcher.abort()
    if (opened) {
      storeState.set({ stage: { type: 'done' }, draft: null })
      void resync()
    }
    void loadStore()
    return
  }
  watcher.abort()
}
