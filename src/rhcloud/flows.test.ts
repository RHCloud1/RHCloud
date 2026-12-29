import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  getProfiles,
  patchProfile,
  rhcloudRequest,
  updateProfile,
} from '@/services/cmds'
import { showNotice } from '@/services/notice-service'
import { openExternalUrl } from '@/utils/open-external-url'

import { cloudState, refreshInfo, runSync } from './cloud-state'
import {
  closeGiftCard,
  giftState,
  openGiftCard,
  orderGiftCard,
  resetGift,
  resumeGiftOrder,
} from './gift-model'
import { enterNextMonth, fetchNextMonth, runsLow } from './next-month'
import { markOutdated } from './state'
import { storage } from './storage'
import { PERIODS } from './store'
import {
  closeCheckout,
  loadStore,
  orderDraft,
  orderWithGiftCard,
  resetStore,
  selectPlan,
  storeState,
  waitForGiftCard,
} from './store-model'
import { hasProfile, signInWithNewPassword, syncSubscription } from './sync'

vi.mock('@tauri-apps/plugin-http', () => ({
  fetch: vi.fn(async () => {
    throw new Error('the domains are blocked')
  }),
}))
vi.mock('@/services/cmds', () => ({
  rhcloudRequest: vi.fn(),
  rhcloudLoadSecrets: vi.fn(async () => null),
  rhcloudSaveSecrets: vi.fn(async () => null),
  getProfiles: vi.fn(async () => ({
    current: 'p',
    items: [{ uid: 'p', type: 'remote', name: 'RHCloud' }],
  })),
  updateProfile: vi.fn(async () => {}),
  patchProfile: vi.fn(async () => {}),
}))
vi.mock('@/services/notice-service', () => ({
  showNotice: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}))
vi.mock('@/utils/open-external-url', () => ({ openExternalUrl: vi.fn() }))

const [month] = PERIODS
const EMAIL = 'someone@example.test'

/** A panel and a shop in memory, behind the app's own entry. */
const createServer = () => {
  const server = {
    balance: 0,
    planId: 0,
    link: 'token',
    used: 0,
    /** End of the current month; 0 when no whole month is left after it. */
    cycleEnd: 0,
    /** The request to move on gets lost on the way to the panel. */
    ignoreAdvance: false,
    /** What the panel answers to a login; empty when it accepts it. */
    loginAnswer: '',
    signedOut: false,
    password: 'forgotten',
    emailCode: '123456',
    orders: [] as any[],
    methods: [] as any[],
    gift: null as any,
    redeemed: [] as string[],
    /** Requests by path, in order. */
    log: [] as string[],
    /** Drops the answer of the next request to this path; the server still acted on it. */
    loseAnswerOf: '',
    refuse: {} as Record<string, string>,
    onRedeem: () => {},
  }
  const fail = (message: string) => ({ status: 400, message })
  const routes: Record<
    string,
    (form: URLSearchParams, query: URLSearchParams, path: string) => any
  > = {
    '/api/v1/user/info': () => ({
      data: {
        balance: server.balance,
        plan_id: server.planId,
        expired_at: null,
        discount: null,
      },
    }),
    '/api/v1/passport/auth/login': () => {
      if (server.loginAnswer) return fail(server.loginAnswer)
      server.signedOut = false
      return { data: { auth_data: 'new token' } }
    },
    '/api/v1/passport/auth/forget': (form) => {
      if (form.get('email_code') !== server.emailCode)
        return fail('邮箱验证码有误')
      server.emailCode = ''
      server.password = form.get('password') ?? ''
      return { data: true }
    },
    '/api/v1/user/getSubscribe': () =>
      server.signedOut
        ? { status: 403, message: '未登录或登陆已过期' }
        : {
            data: {
              plan_id: server.planId,
              plan: { name: 'VIP1' },
              subscribe_url: `https://cad.rhcloud.cc/s/${server.link}`,
              u: 0,
              d: server.used,
              transfer_enable: 100,
              expired_at: null,
            },
          },
    '/api/v1/user/plan/fetch': () => ({
      data: [{ id: 3, name: 'VIP1', month_price: 2500, renew: true }],
    }),
    '/api/v1/user/order/getPaymentMethod': () => ({ data: server.methods }),
    '/api/v1/user/order/fetch': () => ({ data: server.orders }),
    '/api/v1/month-cycle/preview': () => ({
      data: { message: null, credit: 0 },
    }),
    '/api/v1/month-cycle/status': () => ({
      data: {
        can_advance: server.cycleEnd > 0,
        drop_days: 12,
        cycle_end: server.cycleEnd,
        expired_at: 3000,
        advanced_expired_at: server.cycleEnd > 0 ? 2000 : null,
      },
    }),
    '/api/v1/month-cycle/advance': (form) => {
      if (server.ignoreAdvance) return {}
      if (Number(form.get('cycle_end')) !== server.cycleEnd)
        return fail('订阅状态已变化，请刷新页面后再试')
      server.cycleEnd += 100
      server.used = 0
      return { data: {} }
    },
    '/api/v1/user/order/save': (form) => {
      if (server.orders.some(({ status }) => status < 2))
        return fail('您有未付款或开通中的订单')
      const used = Math.min(server.balance, 2500)
      server.balance -= used
      const order = {
        trade_no: `T${server.orders.length + 1}`,
        status: 0,
        period: form.get('period'),
        total_amount: 2500 - used,
        balance_amount: used,
        plan: { name: 'VIP1' },
        created_at: 1,
      }
      server.orders.unshift(order)
      return { data: order.trade_no }
    },
    '/api/v1/user/order/detail': (_, query) => ({
      data: server.orders.find((it) => it.trade_no === query.get('trade_no')),
    }),
    '/api/v1/user/order/checkout': (form) => {
      const order = server.orders.find(
        (it) => it.trade_no === form.get('trade_no'),
      )
      if (order.total_amount > 0) return { data: 'https://pay.test/x', type: 1 }
      order.status = 3
      server.planId = 3
      return { data: true, type: -1 }
    },
    '/api/v1/user/order/check': (_, query) => ({
      data: server.orders.find((it) => it.trade_no === query.get('trade_no'))
        .status,
    }),
    '/api/v1/user/order/cancel': (form) => {
      const order = server.orders.find(
        (it) => it.trade_no === form.get('trade_no'),
      )
      order.status = 2
      server.balance += order.balance_amount
      return { data: true }
    },
    '/api/v1/user/gift-card/redeem': (form) => {
      const code = form.get('code') ?? ''
      if (server.redeemed.includes(code)) return fail('兑换码已使用')
      server.redeemed.push(code)
      server.balance += 2500
      server.onRedeem()
      return { data: { rewards: { balance: 2500 } } }
    },
    '/api/app/products': () => ({
      data: [
        {
          id: 1,
          name: '礼品卡 25 元',
          price: '3.50 USDT',
          in_stock: true,
          methods: [{ code: 'usdt_trc20', name: 'USDT · TRC20' }],
        },
      ],
    }),
    '/api/app/orders': (form) => {
      server.gift = {
        order_no: 'G1',
        product_name: '礼品卡 25 元',
        status: 'pending',
        seconds_left: 1200,
        contact: form.get('contact'),
        pay: {
          type: 'usdt',
          network: 'TRC20',
          network_name: 'TRON (TRC20)',
          address: 'Txyz',
          amount: '3.51',
        },
      }
      return { data: { ...server.gift, token: 'signed' } }
    },
    '/api/app/orders/G1': () => ({ data: server.gift }),
    '/app/domains.json': () => ({ status: 'fail' }),
  }
  vi.mocked(rhcloudRequest).mockImplementation(async (request) => {
    const url = new URL(request.path, 'https://entry.test')
    server.log.push(url.pathname)
    const refusal = server.refuse[url.pathname]
    const answer = refusal
      ? fail(refusal)
      : routes[url.pathname](
          new URLSearchParams(request.body ?? ''),
          url.searchParams,
          url.pathname,
        )
    if (server.loseAnswerOf === url.pathname) {
      server.loseAnswerOf = ''
      throw { code: 'RHCLOUD_UNCONFIRMED', detail: 'timeout' }
    }
    return { status: answer.status ?? 200, body: JSON.stringify(answer) }
  })
  return server
}

const payGiftCard = (server: ReturnType<typeof createServer>) => {
  server.gift = {
    ...server.gift,
    status: 'fulfilled',
    pay: null,
    codes: ['CODE'],
  }
}
const count = (server: ReturnType<typeof createServer>, path: string) =>
  server.log.filter((it) => it === path).length
const stage = () => storeState.get().stage.type
const step = () => giftState.get().step.type
/** Lets everything that is due in the next `ms` happen. */
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

const openCheckout = async () => {
  await loadStore()
  const plan = storeState.get().catalog!.plans[0]
  await selectPlan(plan, month)
}

/** Everything up to the point where the card is being paid. */
const orderCardForPurchase = async () => {
  await openCheckout()
  waitForGiftCard(storeState.get().catalog!.orders)
  openGiftCard(2500, true)
  await pass(0)
  expect(step()).toBe('pick')
  await orderGiftCard()
  expect(step()).toBe('waiting')
}

let server: ReturnType<typeof createServer>

beforeEach(() => {
  vi.useFakeTimers()
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  server = createServer()
  storage.session = {
    email: EMAIL,
    token: 'token',
    password: '',
    loginAt: Date.now(),
  }
  storage.giftOrder = null
  storage.profileUid = 'p'
})

afterEach(async () => {
  resetStore()
  resetGift()
  await pass(60_000)
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('the subscription on this computer', () => {
  it('follows the link and the plan when the panel changes them', async () => {
    const downloads = () => vi.mocked(updateProfile).mock.calls.length
    const lookAgain = async () => {
      await pass(6 * 60_000)
      await refreshInfo()
    }
    server.planId = 3
    markOutdated()
    await refreshInfo()
    expect(downloads()).toBe(1)
    await lookAgain()
    expect(downloads()).toBe(1)

    server.link = 'reset'
    await lookAgain()
    expect(downloads()).toBe(2)
    expect(vi.mocked(patchProfile).mock.lastCall?.[1].url).toContain('/s/reset')

    server.planId = 4
    await lookAgain()
    expect(downloads()).toBe(3)

    // Without a usable plan there is nothing to download, and nothing to complain about.
    server.planId = 0
    server.link = 'again'
    await lookAgain()
    expect(cloudState.get().error).toBe('')
  })

  it('ends the session only when the panel refuses the saved password', async () => {
    const session = { email: EMAIL, token: 'token', loginAt: Date.now() }
    const lookAgain = async () => {
      server.signedOut = true
      storage.session = { ...session, password: 'saved' }
      cloudState.set({ expired: '' })
      markOutdated()
      await runSync()
      return cloudState.get().expired
    }
    expect(await lookAgain()).toBe('')
    expect(cloudState.get().error).toBe('')

    server.loginAnswer = '服务器出错了'
    expect(await lookAgain()).toBe('')
    expect(cloudState.get().error).toBe('服务器出错了')

    server.loginAnswer = '邮箱或密码错误'
    expect(await lookAgain()).toBe('登录已失效，请用新密码重新登录')

    server.loginAnswer = '该账户已被停止使用'
    expect(await lookAgain()).toBe('该账户已被停止使用')
    cloudState.set({ expired: '', error: '' })
  })

  it('is downloaded without asking for the plan again right after that', async () => {
    const asked = () => count(server, '/api/v1/user/getSubscribe')
    server.planId = 3
    markOutdated()
    await syncSubscription()
    expect(asked()).toBe(1)
    await syncSubscription()
    expect(asked()).toBe(1)
    expect(updateProfile).toHaveBeenCalledTimes(2)

    // Replaced on another device: the old link fails, the current one is asked for.
    vi.mocked(updateProfile).mockRejectedValueOnce(new Error('403'))
    await syncSubscription()
    expect(asked()).toBe(2)
    expect(updateProfile).toHaveBeenCalledTimes(4)

    await pass(6 * 60_000)
    await syncSubscription()
    expect(asked()).toBe(3)

    // A purchase, for example.
    markOutdated()
    await syncSubscription()
    expect(asked()).toBe(4)
  })

  it('is missed when the data folder is new', async () => {
    expect(await hasProfile()).toBe(true)
    vi.mocked(getProfiles).mockResolvedValueOnce({ items: [] })
    expect(await hasProfile()).toBe(false)
  })
})

describe('a forgotten password', () => {
  const FORGET = '/api/v1/passport/auth/forget'
  const LOGIN = '/api/v1/passport/auth/login'
  const reset = (code = '123456') =>
    signInWithNewPassword(EMAIL, 'new password', code)

  beforeEach(() => {
    storage.session = null
  })

  it('is replaced and signs in', async () => {
    await reset()
    expect(server.password).toBe('new password')
    expect(storage.session).toMatchObject({
      email: EMAIL,
      token: 'new token',
      password: 'new password',
    })
  })

  it('stays when the code is wrong', async () => {
    await expect(reset('000000')).rejects.toThrow('邮箱验证码有误')
    expect(server.password).toBe('forgotten')
    expect(count(server, LOGIN)).toBe(0)
    expect(storage.session).toBeNull()
  })

  it('is sent once, and the login settles a lost answer', async () => {
    server.loseAnswerOf = FORGET
    await reset()
    expect(count(server, FORGET)).toBe(1)
    expect(storage.session?.password).toBe('new password')
  })

  it('says what is known when the login fails as well', async () => {
    server.loginAnswer = '该账户已被停止使用'
    await expect(reset()).rejects.toThrow('密码已重设')
    server.emailCode = '123456'
    server.loseAnswerOf = FORGET
    await expect(reset()).rejects.toThrow('密码可能已经改了')
    expect(storage.session).toBeNull()
  })
})

describe('moving into the next month', () => {
  const ADVANCE = '/api/v1/month-cycle/advance'

  beforeEach(async () => {
    server.planId = 3
    server.used = 100
    server.cycleEnd = 1000
    markOutdated()
    await runSync()
  })
  afterEach(() => cloudState.set({ info: null, error: '' }))

  it('is only offered while a whole month is left', async () => {
    expect(await fetchNextMonth()).toEqual({
      dropDays: 12,
      expiredAt: 3000,
      newExpiredAt: 2000,
      cycleEnd: 1000,
    })
    server.cycleEnd = 0
    expect(await fetchNextMonth()).toBeNull()
    server.refuse['/api/v1/month-cycle/status'] = 'no such plugin'
    await expect(fetchNextMonth()).rejects.toThrow('no such plugin')
  })

  it('is not offered before more than 80% of the traffic is used', () => {
    const info = cloudState.get().info!
    const at = (upload: number, download: number, transferEnable = 100) =>
      runsLow({ ...info, upload, download, transferEnable })
    expect(at(10, 70)).toBe(false)
    expect(at(11, 70)).toBe(true)
    expect(at(20, 90)).toBe(true)
    expect(at(0, 0, 0)).toBe(false)
    expect(runsLow(null)).toBe(false)
  })

  it('brings the traffic back and fetches the nodes', async () => {
    expect(updateProfile).not.toHaveBeenCalled()
    await enterNextMonth((await fetchNextMonth())!)
    expect(cloudState.get().info?.download).toBe(0)
    expect(cloudState.get().error).toBe('')
    expect(updateProfile).toHaveBeenCalledTimes(1)
    expect(showNotice.success).toHaveBeenCalledTimes(1)
  })

  it('also works early, and leaves the nodes alone then', async () => {
    server.used = 40
    markOutdated()
    await runSync()
    vi.mocked(updateProfile).mockClear()
    await enterNextMonth((await fetchNextMonth())!)
    expect(server.cycleEnd).toBe(1100)
    expect(cloudState.get().info?.download).toBe(0)
    expect(updateProfile).not.toHaveBeenCalled()
    expect(showNotice.success).toHaveBeenCalledWith(
      '已进入下一个月，流量已重置。',
      8000,
    )
  })

  it('does not take traffic that was left for a yes', async () => {
    server.used = 40
    markOutdated()
    await runSync()
    const next = (await fetchNextMonth())!
    server.ignoreAdvance = true
    server.loseAnswerOf = ADVANCE
    await enterNextMonth(next)
    expect(showNotice.success).not.toHaveBeenCalled()
    expect(showNotice.error).toHaveBeenCalledTimes(1)
  })

  it('never drops a second month', async () => {
    const next = (await fetchNextMonth())!
    server.loseAnswerOf = ADVANCE
    await enterNextMonth(next)
    expect(count(server, ADVANCE)).toBe(1)
    expect(server.cycleEnd).toBe(1100)
    // The panel had done it: the traffic is back.
    expect(showNotice.success).toHaveBeenCalledTimes(1)

    await enterNextMonth(next)
    expect(server.cycleEnd).toBe(1100)
    expect(showNotice.success).toHaveBeenCalledTimes(1)
    expect(showNotice.error).toHaveBeenCalledTimes(1)
  })
})

describe('buying a plan', () => {
  it('opens it at once when the balance is enough', async () => {
    server.balance = 3000
    await openCheckout()
    expect(storeState.get().draft?.ready).toBe(true)
    orderDraft([])
    await pass(100)
    expect(stage()).toBe('done')
    expect(server.balance).toBe(500)
    expect(count(server, '/api/v1/user/order/save')).toBe(1)
    // The checkout is gone and the nodes are being fetched.
    expect(storeState.get().draft).toBeNull()
    expect(updateProfile).toHaveBeenCalledTimes(1)
  })

  it('buys a gift card, redeems it and opens the plan by itself', async () => {
    await orderCardForPurchase()
    expect(server.gift.contact).toBe(EMAIL)
    expect(storage.giftOrder?.orderNo).toBe('G1')
    await pass(5000)
    expect(step()).toBe('waiting')
    payGiftCard(server)
    await pass(6000)
    expect(server.redeemed).toEqual(['CODE'])
    expect(stage()).toBe('done')
    expect(server.planId).toBe(3)
    expect(server.balance).toBe(0)
    expect(storage.giftOrder).toBeNull()
    expect(giftState.get().open).toBe(false)
    expect(count(server, '/api/v1/user/order/save')).toBe(1)
  })

  it('redeems a card that is paid after its dialog was closed, but buys nothing then', async () => {
    await orderCardForPurchase()
    closeGiftCard()
    payGiftCard(server)
    await pass(31_000)
    expect(server.redeemed).toEqual(['CODE'])
    expect(server.balance).toBe(2500)
    expect(count(server, '/api/v1/user/order/save')).toBe(0)
    // The checkout is still there and shows that nothing is left to pay.
    expect(storeState.get().catalog?.account.balance).toBe(2500)
    expect(storeState.get().draft).not.toBeNull()
    expect(giftState.get().open).toBe(false)
  })

  it('goes on after a restart with a card that was being paid', async () => {
    await orderCardForPurchase()
    const saved = storage.giftOrder
    resetStore()
    resetGift()
    storage.giftOrder = saved
    payGiftCard(server)
    await resumeGiftOrder()
    await pass(100)
    expect(server.redeemed).toEqual(['CODE'])
    expect(server.balance).toBe(2500)
    expect(showNotice.success).toHaveBeenCalledWith(
      '成功兑换 1 张，余额增加 ¥25',
      8000,
    )
  })

  it('leaves the order of another account alone', async () => {
    await orderCardForPurchase()
    const saved = storage.giftOrder
    resetGift()
    storage.session = { ...storage.session!, email: 'other@example.test' }
    storage.giftOrder = saved
    payGiftCard(server)
    await resumeGiftOrder()
    await pass(60_000)
    expect(server.redeemed).toEqual([])
    expect(storage.giftOrder).toEqual(saved)
  })

  it('never redeems the rest of a payment for the next account', async () => {
    await orderCardForPurchase()
    payGiftCard(server)
    server.gift.codes = ['CODE', 'CODE-2']
    server.onRedeem = () => {
      storage.session = {
        email: 'other@example.test',
        token: 'other',
        password: '',
        loginAt: Date.now(),
      }
      resetGift()
    }
    await pass(60_000)
    expect(server.redeemed).toEqual(['CODE'])
    expect(storage.giftOrder?.orderNo).toBe('G1')
  })

  it('does not order when something changed while the card was being paid', async () => {
    await orderCardForPurchase()
    // An order from somewhere else that the user never agreed to replace.
    server.orders.unshift({
      trade_no: 'OTHER',
      status: 0,
      period: 'month_price',
      total_amount: 2500,
      balance_amount: 0,
      plan: { name: 'VIP1' },
    })
    payGiftCard(server)
    await pass(6000)
    expect(server.redeemed).toEqual(['CODE'])
    expect(count(server, '/api/v1/user/order/save')).toBe(0)
    expect(count(server, '/api/v1/user/order/cancel')).toBe(0)
    expect(stage()).toBe('idle')
    expect(showNotice.info).toHaveBeenCalledWith(
      '礼品卡已充进余额，还没有开通。请核对金额后继续。',
      8000,
    )
  })

  it('replaces an unpaid order that the user agreed to cancel', async () => {
    server.balance = 500
    server.orders = [
      {
        trade_no: 'OLD',
        status: 0,
        period: 'month_price',
        total_amount: 500,
        balance_amount: 2000,
        plan: { name: 'VIP1' },
      },
    ]
    await openCheckout()
    // The 20 held by the old order come back first.
    orderDraft(storeState.get().catalog!.orders)
    await pass(100)
    expect(stage()).toBe('done')
    expect(server.orders.find((it) => it.trade_no === 'OLD').status).toBe(2)
    expect(server.balance).toBe(0)
  })
})

describe('lost answers', () => {
  it('never creates a second order', async () => {
    server.balance = 3000
    await openCheckout()
    server.loseAnswerOf = '/api/v1/user/order/save'
    orderDraft([])
    await pass(100)
    expect(storeState.get().stage).toMatchObject({
      type: 'failed',
      message: expect.stringContaining('可能已经生效'),
    })
    expect(count(server, '/api/v1/user/order/save')).toBe(1)
    // The order that did get through is on the page, to be opened or cancelled.
    expect(storeState.get().catalog?.orders).toHaveLength(1)
  })

  it('asks for the state of an order that was paid from the balance', async () => {
    server.balance = 3000
    await openCheckout()
    server.loseAnswerOf = '/api/v1/user/order/checkout'
    orderDraft([])
    await pass(100)
    expect(stage()).toBe('done')
    expect(count(server, '/api/v1/user/order/checkout')).toBe(1)
  })

  it('keeps the code of a card when redeeming it is unconfirmed', async () => {
    await orderCardForPurchase()
    server.loseAnswerOf = '/api/v1/user/gift-card/redeem'
    payGiftCard(server)
    await pass(6000)
    expect(giftState.get().step).toMatchObject({
      type: 'codes',
      codes: ['CODE'],
    })
    expect(storage.giftOrder).not.toBeNull()
    expect(count(server, '/api/v1/user/gift-card/redeem')).toBe(1)
    expect(count(server, '/api/v1/user/order/save')).toBe(0)
  })

  it('stays on the choice of cards when ordering one failed', async () => {
    await openCheckout()
    openGiftCard(2500, true)
    await pass(0)
    server.refuse['/api/app/orders'] = '商品不存在或已下架。'
    await orderGiftCard()
    expect(giftState.get().step).toMatchObject({
      type: 'pick',
      ordering: false,
    })
    expect(showNotice.error).toHaveBeenCalledWith(
      '商品不存在或已下架。',
      undefined,
    )
    expect(storage.giftOrder).toBeNull()
  })
})

describe('paying online', () => {
  beforeEach(() => {
    server.methods = [{ id: 7, name: '支付宝' }]
  })

  it('opens the payment page and notices the payment', async () => {
    await openCheckout()
    orderDraft([])
    await pass(100)
    expect(openExternalUrl).toHaveBeenCalledWith('https://pay.test/x')
    expect(stage()).toBe('idle')
    expect(storeState.get().draft).toBeNull()
    expect(storeState.get().catalog?.orders).toHaveLength(1)
    await pass(20_000)
    expect(stage()).toBe('idle')
    server.orders[0].status = 3
    await pass(6000)
    expect(stage()).toBe('done')
    expect(updateProfile).toHaveBeenCalledTimes(1)
    // And stops asking then.
    const asked = count(server, '/api/v1/user/order/check')
    await pass(60_000)
    expect(count(server, '/api/v1/user/order/check')).toBe(asked)
  })

  it('stops watching after a sign-out', async () => {
    await openCheckout()
    orderDraft([])
    await pass(100)
    resetStore()
    const asked = count(server, '/api/v1/user/order/check')
    await pass(60_000)
    expect(count(server, '/api/v1/user/order/check')).toBe(asked)
    expect(storeState.get().catalog).toBeNull()
  })
})

it('closing the checkout forgets what was agreed', async () => {
  await openCheckout()
  waitForGiftCard([])
  closeCheckout()
  server.balance = 2500
  orderWithGiftCard()
  await pass(100)
  expect(count(server, '/api/v1/user/order/save')).toBe(0)
})
