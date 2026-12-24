import { describe, expect, it } from 'vitest'

import {
  faceValue,
  isBuyable,
  newPassword,
  parseGiftOrder,
  parseProducts,
  parseSavedGiftOrder,
  suggestCard,
  type GiftProduct,
} from './gift-shop'

const usdt = [{ code: 'usdt_trc20', name: 'USDT · TRC20' }]
const card = (id: number, name: string, inStock = true): GiftProduct => ({
  id,
  name,
  price: '1.00 USDT',
  inStock,
  methods: usdt,
})

describe('gift shop', () => {
  it('shows what the shop sends', () => {
    const products = parseProducts({
      status: 'success',
      data: [
        {
          id: 1,
          name: '礼品卡 25 元',
          price: '3.50 USDT',
          in_stock: true,
          methods: usdt,
        },
        {
          id: 2,
          name: '礼品卡 70 元',
          price: '￥70.00',
          in_stock: true,
          methods: [],
        },
      ],
    })
    expect(products[0]).toEqual({
      ...card(1, '礼品卡 25 元'),
      price: '3.50 USDT',
    })
    expect(isBuyable(products[0])).toBe(true)
    // Priced in a currency that no payment method of the shop takes.
    expect(products[1].price).toBe('￥70.00')
    expect(isBuyable(products[1])).toBe(false)
  })

  it('reads the face value from the name', () => {
    expect(faceValue(card(1, '礼品卡 25 元'))).toBe(2500)
    expect(faceValue(card(1, 'RHCloud 充值卡10.5元'))).toBe(1050)
    expect(faceValue(card(1, '￥70 礼品卡'))).toBe(7000)
    expect(faceValue(card(1, '月卡 30 天'))).toBeNull()
  })

  it('suggests the smallest card that is enough', () => {
    const cards = [
      card(4, '礼品卡 240 元'),
      card(1, '礼品卡 25 元'),
      card(3, '礼品卡 130 元'),
      card(2, '礼品卡 70 元', false),
      card(5, '神秘卡'),
    ]
    expect(suggestCard(cards, 2500)?.id).toBe(1)
    expect(suggestCard(cards, 2501)?.id).toBe(3)
    expect(suggestCard(cards, 24001)).toBeNull()
    expect(suggestCard(cards, 0)).toBeNull()
  })

  it('reads orders', () => {
    const waiting = parseGiftOrder({
      order_no: 'A1',
      product_name: '礼品卡 25 元',
      amount: '3.50 USDT',
      status: 'pending',
      seconds_left: 1199,
      pay: {
        type: 'usdt',
        network: 'TRC20',
        network_name: 'TRON (TRC20)',
        address: 'Txyz',
        amount: '3.51',
      },
    })
    expect(waiting.pay).toEqual({
      type: 'usdt',
      network: 'TRC20',
      networkName: 'TRON (TRC20)',
      address: 'Txyz',
      amount: '3.51',
    })
    expect(waiting.secondsLeft).toBe(1199)
    expect(waiting.codes).toEqual([])

    const order = (pay: unknown) =>
      parseGiftOrder({ order_no: 'A2', status: 'pending', pay }).pay
    expect(order({ type: 'page', url: 'https://a.test/x' })).toEqual({
      type: 'page',
      url: 'https://a.test/x',
    })
    expect(order({ type: 'new' })).toBeNull()

    const paid = parseGiftOrder({
      order_no: 'A1',
      status: 'fulfilled',
      codes: ['CODE-1 ', ''],
    })
    expect(paid.status).toBe('fulfilled')
    expect(paid.codes).toEqual(['CODE-1'])
    expect(paid.pay).toBeNull()
    // Nothing to redeem: that needs someone to look at it.
    expect(
      parseGiftOrder({ order_no: 'A1', status: 'fulfilled', codes: [''] })
        .status,
    ).toBe('abnormal')
    expect(() => parseGiftOrder({ status: 'pending' })).toThrow()
  })

  it('only takes complete saved orders', () => {
    const saved = {
      email: 'a@b.test',
      orderNo: 'A1',
      token: 'token.sig',
      password: 'secret',
      createdAt: 1798123003000,
    }
    expect(parseSavedGiftOrder(JSON.parse(JSON.stringify(saved)))).toEqual(
      saved,
    )
    expect(parseSavedGiftOrder({})).toBeNull()
    expect(parseSavedGiftOrder(null)).toBeNull()
    expect(parseSavedGiftOrder('not an order')).toBeNull()
  })

  it('makes passwords that fit the rules of the shop', () => {
    const password = newPassword()
    expect(password).toMatch(/^[a-z2-9]{6,20}$/)
    expect(newPassword()).not.toBe(password)
  })
})
