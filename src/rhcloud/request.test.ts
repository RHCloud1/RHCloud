import { fetch } from '@tauri-apps/plugin-http'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { rhcloudRequest } from '@/services/cmds'

import {
  ApiError,
  ask,
  askShop,
  AuthExpiredError,
  postToPanel,
  postToShop,
  UnconfirmedError,
} from './request'

vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }))
vi.mock('@/services/cmds', () => ({
  rhcloudRequest: vi.fn(),
  rhcloudLoadSecrets: vi.fn(),
  rhcloudSaveSecrets: vi.fn(),
}))
vi.mock('@root/package.json', () => ({ version: '0.0.0' }))

const entry = vi.mocked(rhcloudRequest)
const domain = vi.mocked(fetch)
const ok = '{"status":"success","data":{"x":1}}'
const page = '<!DOCTYPE html><html></html>'

const respond = (status: number, body: string) => new Response(body, { status })
/** What the domains answer, by address; anything else fails. */
const domains = (answers: Record<string, () => Response>) =>
  domain.mockImplementation(async (url) => {
    const answer = Object.entries(answers).find(([start]) =>
      String(url).startsWith(start),
    )
    if (!answer) throw new Error('unreachable')
    return answer[1]()
  })
const posts = () =>
  domain.mock.calls.filter(([, init]) => init?.method === 'POST')

beforeEach(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  entry.mockReset().mockResolvedValue(null)
  domain.mockReset()
  domains({})
})

describe('reading', () => {
  it('asks through the entry and leaves the domains alone', async () => {
    entry.mockResolvedValue({ status: 200, body: ok })
    expect((await ask('/api/v1/x', { token: 't' })).data.x).toBe(1)
    expect(entry.mock.calls[0][0]).toMatchObject({
      path: '/api/v1/x',
      headers: { Authorization: 't' },
      body: null,
      probe_path: null,
    })
    expect(domain).not.toHaveBeenCalled()
  })

  it('uses what the weekly check announced, without a new version', async () => {
    const status = {
      version: 1,
      entries: ['entry.test'],
      domains: [{ url: 'https://new.test' }],
    }
    localStorage.setItem('rhcloud.domainStatus', JSON.stringify(status))
    domains({ 'https://new.test': () => respond(200, ok) })
    expect((await ask('/api/v1/x')).data.x).toBe(1)
    expect(entry.mock.calls[0][0]).toMatchObject({
      entry_hosts: ['entry.test'],
      panel_hosts: ['new.test'],
    })
  })

  it('goes on to the domains and skips one that shows a page', async () => {
    domains({
      'https://cad.rhcloud.cc': () => respond(200, page),
      'https://abs.rhcloud.cc': () => respond(200, ok),
    })
    expect((await ask('/api/v1/x')).data.x).toBe(1)
    // abc.rhcloud.cc, between them, did not answer at all.
    expect(domain).toHaveBeenCalledTimes(3)
    domain.mockClear()
    await ask('/api/v1/x')
    expect(String(domain.mock.calls[0][0])).toBe(
      'https://abs.rhcloud.cc/api/v1/x',
    )
  })

  it('a failing entry is no reason to give up', async () => {
    entry.mockRejectedValue(new Error('broken'))
    domains({ 'https://cad.rhcloud.cc': () => respond(200, ok) })
    expect((await ask('/api/v1/x')).data.x).toBe(1)
  })

  it('only the panel can end the session', async () => {
    const refusal = '{"status":"fail","message":"未登录或登录已过期"}'
    entry.mockResolvedValue({ status: 403, body: refusal })
    await expect(ask('/api/v1/x')).rejects.toBeInstanceOf(AuthExpiredError)
    const error = await askShop('/api/app/products').catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).not.toBeInstanceOf(AuthExpiredError)
  })

  it('passes on what the panel says', async () => {
    entry.mockResolvedValue({
      status: 400,
      body: '{"status":"fail","message":"优惠券无效"}',
    })
    await expect(ask('/api/v1/x')).rejects.toThrow('优惠券无效')
  })
})

describe('posting once', () => {
  const post = () => postToPanel('/api/v1/pay', 't', { a: 'b c' })

  it('goes out through the entry with a check before it', async () => {
    entry.mockResolvedValue({ status: 200, body: ok })
    await post()
    expect(entry).toHaveBeenCalledTimes(1)
    expect(entry.mock.calls[0][0]).toMatchObject({
      body: 'a=b+c',
      headers: { Referer: 'https://cad.rhcloud.cc/' },
      probe_path: '/api/v1/guest/comm/config',
    })
    expect(domain).not.toHaveBeenCalled()
  })

  it('is never repeated on a domain after the entry lost the answer', async () => {
    entry.mockRejectedValue({ code: 'RHCLOUD_UNCONFIRMED', detail: '' })
    await expect(post()).rejects.toBeInstanceOf(UnconfirmedError)
    expect(domain).not.toHaveBeenCalled()
  })

  it('goes to one domain that answers, exactly once', async () => {
    let checks = 0
    domains({
      'https://cad.rhcloud.cc/api/v1/guest': () => respond(200, page),
      'https://syn.ffhy.uk/api/v1/guest': () => respond(200, ok),
      'https://syn.ffhy.uk/api/v1/pay': () => {
        checks += 1
        throw new Error('timeout')
      },
    })
    await expect(post()).rejects.toBeInstanceOf(UnconfirmedError)
    expect(checks).toBe(1)
    expect(posts()).toHaveLength(1)
  })

  it('sends nothing when no domain answers', async () => {
    await expect(post()).rejects.toThrow('无法连接 RHCloud 服务器')
    expect(posts()).toHaveLength(0)
  })

  it('takes a page instead of an answer as unconfirmed', async () => {
    entry.mockResolvedValue({ status: 502, body: page })
    await expect(post()).rejects.toBeInstanceOf(UnconfirmedError)
    expect(domain).not.toHaveBeenCalled()
  })

  it('shows why the shop refused an order', async () => {
    entry.mockResolvedValue({
      status: 400,
      body: '{"status":"fail","message":"商品不存在或已下架。"}',
    })
    const order = postToShop('/api/app/orders', {}, '/api/app/products')
    await expect(order).rejects.toThrow('商品不存在或已下架。')
  })

  it('orders nothing from a shop that cannot be reached', async () => {
    const order = () => postToShop('/api/app/orders', {}, '/api/app/products')
    await expect(order()).rejects.toThrow('暂时连不上发卡站')
    domains({ 'https://pay.rhcloud.cc': () => respond(200, page) })
    await expect(order()).rejects.toThrow('暂时连不上发卡站')
    expect(posts()).toHaveLength(0)
  })
})
