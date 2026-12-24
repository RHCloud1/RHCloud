import { describe, expect, it } from 'vitest'

import {
  money,
  parseFeatures,
  parseOrder,
  parsePlan,
  PERIODS,
  quote,
  savedPercent,
  type Coupon,
} from './store'

const [month, quarter, , year] = PERIODS
const coupon = (fixed: boolean, value: number): Coupon => ({
  code: 'A',
  name: 'A',
  fixed,
  value,
})
const plain = (text: string) => ({ text, links: [] })

describe('store', () => {
  it('balance covers the price', () => {
    const result = quote(2500, null, 0, 0, 7000)
    expect(result.balanceUsed).toBe(2500)
    expect(result.due).toBe(0)
  })

  it('deductions apply in the order the panel uses', () => {
    // 20% coupon and 10% member discount both count from the full price, then credit, then balance
    expect(quote(10000, coupon(false, 20), 10, 3000, 1500)).toEqual({
      price: 10000,
      couponOff: 2000,
      discountOff: 1000,
      creditUsed: 3000,
      creditLeft: 0,
      balanceUsed: 1500,
      due: 2500,
    })
  })

  it('nothing goes below zero', () => {
    const result = quote(2500, coupon(true, 9900), 50, 1000, 1000)
    expect(result.couponOff).toBe(2500)
    expect(result.discountOff).toBe(0)
    expect(result.creditLeft).toBe(1000)
    expect(result.balanceUsed).toBe(0)
    expect(result.due).toBe(0)
  })

  it('reads plan prices in cents', () => {
    const plan = parsePlan({
      id: 1,
      name: 'VIP1',
      month_price: 50.0,
      quarter_price: 7000,
      year_price: null,
      transfer_enable: 200,
      speed_limit: null,
      capacity_limit: null,
      renew: true,
      content: null,
    })
    expect(plan.prices).toEqual({ month_price: 50, quarter_price: 7000 })
    expect(money(plan.prices.month_price ?? 0)).toBe('¥0.50')
    expect(money(plan.prices.quarter_price ?? 0)).toBe('¥70')
    expect(plan.trafficGb).toBe(200)
    expect(plan.soldOut).toBe(false)
    expect(plan.features).toEqual([])
  })

  it('knows sold out plans', () => {
    const soldOut = (limit: unknown) =>
      parsePlan({ id: 1, capacity_limit: limit }).soldOut
    expect(soldOut('Sold out')).toBe(true)
    expect(soldOut(0)).toBe(true)
    expect(soldOut(5)).toBe(false)
    expect(soldOut(null)).toBe(false)
  })

  it('compares prices to paying monthly', () => {
    const plan = parsePlan({
      month_price: 2500,
      quarter_price: 7400,
      year_price: 24000,
    })
    expect(savedPercent(plan, year)).toBe(20)
    expect(savedPercent(plan, quarter)).toBe(0)
    expect(savedPercent(plan, month)).toBe(0)
  })

  it('reads orders', () => {
    const order = parseOrder({
      trade_no: 'T1',
      status: 0,
      period: 'month_price',
      total_amount: 500,
      balance_amount: null,
      plan: { name: 'VIP1' },
    })
    expect(order).toMatchObject({ due: 500, balanceUsed: 0, planName: 'VIP1' })
    expect(order.period).toBe(month)
    expect(parseOrder({ period: 'reset_price' }).period).toBeNull()
  })

  it('reads plan descriptions', () => {
    const expected = [plain('200 GB 流量'), plain('不限速')]
    expect(parseFeatures('## 200 GB 流量\n---\n- **不限速**\n')).toEqual(
      expected,
    )
    expect(
      parseFeatures('<ul><li>200 GB 流量</li><li>不限速</li></ul>'),
    ).toEqual(expected)
    expect(
      parseFeatures(
        '[{"feature":"200 GB 流量","support":true},{"feature":"4K","support":false},{"feature":"不限速","support":true}]',
      ),
    ).toEqual(expected)
  })

  it('leaves out a line that only opens the gift card shop', () => {
    const features = (content: string) =>
      parsePlan({ content }).features.map(({ text }) => text)
    expect(features('[点击此处购买礼品卡](https://pay.rhcloud.cc)')).toEqual([])
    expect(
      features('- 不限速\n- 👉 [买礼品卡](https://pay.rhcloud.cc/) ！'),
    ).toEqual(['不限速'])
    expect(features('[说明](https://a.test)')).toEqual(['说明'])
    expect(features('不限速，先[买礼品卡](https://pay.rhcloud.cc)')).toEqual([
      '不限速，先买礼品卡',
    ])
  })

  it('keeps links in plan descriptions', () => {
    const shop = 'https://pay.rhcloud.cc'
    expect(parseFeatures(`[点击此处购买礼品卡](${shop})`)).toEqual([
      { text: '点击此处购买礼品卡', links: [{ start: 0, end: 9, url: shop }] },
    ])
    expect(
      parseFeatures(
        `- 先看 **[说明](https://a.test/__x?b=1&amp;c=2 "标题")** 再到 <a class="x" href='${shop}'><b>商店</b></a> 买`,
      ),
    ).toEqual([
      {
        text: '先看 说明 再到 商店 买',
        links: [
          { start: 3, end: 5, url: 'https://a.test/__x?b=1&c=2' },
          { start: 9, end: 11, url: shop },
        ],
      },
    ])
    expect(parseFeatures('[不是网页](javascript:alert)')).toEqual([
      plain('不是网页'),
    ])
  })
})
