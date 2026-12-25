import { showNotice } from '@/services/notice-service'

import { UnconfirmedError } from './api'
import { cloudState, describeError, notifyError, resync } from './cloud-state'
import { createReloader, createState } from './state'
import { storage } from './storage'
import {
  changePassword,
  fetchAccount,
  fetchOrders,
  resetSubscription,
  type Account,
  type Order,
} from './store'
import { refreshSubscriptionInfo, withFreshToken } from './sync'

interface AccountState {
  account: Account | null
  /** Null when they could not be loaded. */
  orders: Order[] | null
  loading: boolean
  error: string
  /** Something is being changed: password or subscription. */
  working: boolean
}

const initial: AccountState = {
  account: null,
  orders: null,
  loading: false,
  error: '',
  working: false,
}

/** State of the user center. */
export const accountState = createState<AccountState>(initial)

/** Changes on every sign-out: what is still running then belongs to someone else. */
let owner = 0

export const resetAccount = () => {
  owner += 1
  accountState.set(initial)
}

export const loadAccount = createReloader(async () => {
  const current = owner
  accountState.set({ loading: true })
  try {
    // First and alone: it settles the token and the way to the panel for the others.
    const account = await withFreshToken(fetchAccount)
    if (current !== owner) return false
    accountState.set({ account, error: '' })
    const [orders] = await Promise.all([
      withFreshToken(fetchOrders).catch(() => null),
      refreshSubscriptionInfo().then((info) => cloudState.set({ info })),
    ])
    if (current !== owner) return false
    accountState.set({ orders, loading: false })
    return orders !== null
  } catch (error) {
    if (current !== owner) return false
    accountState.set({ loading: false, error: describeError(error) })
    return false
  }
})

const work = async (change: () => Promise<void>) => {
  if (accountState.get().working) return
  const current = owner
  accountState.set({ working: true })
  try {
    await change()
  } catch (error) {
    if (current === owner) notifyError(error, 8000)
  }
  if (current !== owner) return
  accountState.set({ working: false })
  void loadAccount()
}

export const changeAccountPassword = (
  oldPassword: string,
  newPassword: string,
) =>
  work(async () => {
    try {
      await withFreshToken((token) =>
        changePassword(token, oldPassword, newPassword),
      )
    } catch (error) {
      if (!(error instanceof UnconfirmedError)) throw error
      showNotice.info(
        '没有收到回应，密码可能已经改了。请退出后用新密码登录试试。',
        10_000,
      )
      return
    }
    const { session } = storage
    if (session?.password)
      storage.session = { ...session, password: newPassword }
    showNotice.success('密码已修改，其他设备需要重新登录。', 6000)
  })

export const resetAccountSubscription = () =>
  work(async () => {
    await withFreshToken(resetSubscription)
    const synced = await resync()
    showNotice.success(
      synced
        ? '已重置，节点也已更新。其他设备要重新更新订阅才能用。'
        : '已重置，但节点还没有更新，请在首页点「同步订阅」。',
      8000,
    )
  })
