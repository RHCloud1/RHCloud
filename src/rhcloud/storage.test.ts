import { beforeEach, describe, expect, it, vi } from 'vitest'

import { rhcloudLoadSecrets, rhcloudSaveSecrets } from '@/services/cmds'

vi.mock('@/services/cmds', () => ({
  rhcloudLoadSecrets: vi.fn(),
  rhcloudSaveSecrets: vi.fn(),
}))

const load = vi.mocked(rhcloudLoadSecrets)
const save = vi.mocked(rhcloudSaveSecrets)
const session = {
  email: 'a@b.test',
  token: 't',
  password: 'p',
  loginAt: Date.now(),
}
let plain: Map<string, string>

/** A fresh start of the app. */
const start = async () => {
  vi.resetModules()
  const module = await import('./storage')
  await module.loadSecrets()
  return module
}

beforeEach(() => {
  plain = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => plain.get(key) ?? null,
    setItem: (key: string, value: string) => plain.set(key, value),
    removeItem: (key: string) => plain.delete(key),
  })
  load.mockReset().mockResolvedValue(null)
  save.mockReset().mockResolvedValue(null)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('the saved account', () => {
  it('is there before the first page asks for it', async () => {
    load.mockResolvedValue(JSON.stringify({ session }))
    const { hasFreshSession, storage } = await start()
    expect(storage.session).toEqual(session)
    expect(hasFreshSession()).toBe(true)
    expect(save).not.toHaveBeenCalled()
  })

  it('moves out of the readable storage of older versions', async () => {
    plain.set('rhcloud.session', JSON.stringify(session))
    const { storage } = await start()
    expect(storage.session).toEqual(session)
    expect(save).toHaveBeenCalledWith(JSON.stringify({ session }))
    expect(plain.has('rhcloud.session')).toBe(false)
  })

  it('stays where it was as long as it cannot be saved', async () => {
    plain.set('rhcloud.session', JSON.stringify(session))
    save.mockRejectedValue(new Error('disk full'))
    const { storage } = await start()
    expect(storage.session).toEqual(session)
    expect(plain.has('rhcloud.session')).toBe(true)
  })

  it('is empty when the file cannot be read', async () => {
    load.mockRejectedValue(new Error('broken'))
    expect((await start()).storage.session).toBeNull()
    load.mockResolvedValue('not json')
    expect((await start()).storage.session).toBeNull()
    load.mockResolvedValue('null')
    expect((await start()).storage.session).toBeNull()
  })

  it('keeps an open gift card order when signing out, and saves in order', async () => {
    const { storage } = await start()
    const giftOrder = {
      email: 'a@b.test',
      orderNo: 'G1',
      token: 't',
      password: 'p',
      createdAt: 1,
    }
    storage.session = session
    storage.giftOrder = giftOrder
    storage.session = null
    storage.giftOrder = null
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(4))
    expect(save.mock.calls.map(([text]) => text)).toEqual([
      JSON.stringify({ session }),
      JSON.stringify({ session, giftOrder }),
      JSON.stringify({ session: null, giftOrder }),
      '',
    ])
  })
})
