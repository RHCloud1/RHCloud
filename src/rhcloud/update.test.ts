import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  cancelUpdateDownload,
  rhcloudInstallUpdate,
  rhcloudRequest,
} from '@/services/cmds'
import { showNotice } from '@/services/notice-service'

import {
  checkForUpdate,
  closeUpdate,
  installUpdate,
  lookForUpdate,
  parseUpdate,
  updateState,
} from './update'

vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }))
vi.mock('@/services/cmds', () => ({
  rhcloudRequest: vi.fn(),
  rhcloudLoadSecrets: vi.fn(),
  rhcloudSaveSecrets: vi.fn(),
  rhcloudInstallUpdate: vi.fn(),
  cancelUpdateDownload: vi.fn(),
}))
vi.mock('@/services/notice-service', () => ({
  showNotice: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))
vi.mock('@root/package.json', () => ({ version: '1.0.9' }))

const server = vi.mocked(rhcloudRequest)
const install = vi.mocked(rhcloudInstallUpdate)

const listing = (windows?: object) =>
  JSON.stringify({
    version: 1,
    domains: [{ url: 'https://a.test' }],
    ...(windows ? { apps: { windows } } : {}),
  })
const offer = {
  version: '1.0.10',
  notes: 'better',
  size: 200,
  urls: ['https://a.test/x.exe', 'http://b.test/x.exe'],
  signature: 's',
}
const answers = (body: string) =>
  server.mockResolvedValue({ status: 200, body })

beforeEach(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  vi.clearAllMocks()
  server.mockResolvedValue(null)
  updateState.set({ update: null, open: false, phase: 'offered', percent: 0 })
})

describe('what counts as an update', () => {
  it('is a higher version, by numbers and not by letters', () => {
    const at = (current: string) =>
      parseUpdate(listing(offer), current)?.version
    expect(at('1.0.9')).toBe('1.0.10')
    expect(at('1.0')).toBe('1.0.10')
    expect(at('1.0.10')).toBeUndefined()
    // Someone with a test version is ahead of what is published.
    expect(at('1.0.11')).toBeUndefined()
    expect(at('1.1.0')).toBeUndefined()
  })

  it('only comes over https and with everything it needs', () => {
    expect(parseUpdate(listing(offer), '1.0.0')?.urls).toEqual([
      'https://a.test/x.exe',
    ])
    for (const broken of [
      { ...offer, urls: ['http://b.test/x.exe'] },
      { ...offer, signature: undefined },
      { ...offer, version: 'latest' },
      undefined,
    ])
      expect(parseUpdate(listing(broken), '1.0.0')).toBeNull()
    expect(parseUpdate('', '1.0.0')).toBeNull()
  })
})

describe('telling the user', () => {
  it('speaks up once for each version', async () => {
    answers(listing(offer))
    await lookForUpdate()
    expect(updateState.get().open).toBe(true)
    closeUpdate()
    await lookForUpdate()
    expect(updateState.get()).toMatchObject({ open: false })
    expect(updateState.get().update?.version).toBe('1.0.10')
    // The answer is good for a day.
    expect(server).toHaveBeenCalledTimes(1)
  })

  it('says nothing by itself when there is nothing', async () => {
    answers(listing())
    await lookForUpdate()
    expect(updateState.get().open).toBe(false)
    expect(showNotice.success).not.toHaveBeenCalled()
  })

  it('always answers the button', async () => {
    await checkForUpdate()
    expect(showNotice.error).toHaveBeenCalledTimes(1)
    answers(listing())
    await checkForUpdate()
    expect(showNotice.success).toHaveBeenCalledTimes(1)
    answers(listing(offer))
    await checkForUpdate()
    expect(updateState.get().open).toBe(true)
  })
})

describe('installing', () => {
  beforeEach(async () => {
    answers(listing(offer))
    await checkForUpdate()
  })

  it('counts from the beginning again on the next domain', async () => {
    const seen: number[] = []
    install.mockImplementation(async (_, onEvent) => {
      const send = (chunkLength: number) => {
        onEvent({ event: 'Progress', data: { chunkLength } })
        seen.push(updateState.get().percent)
      }
      onEvent({ event: 'Started', data: { contentLength: 200 } })
      send(100)
      onEvent({ event: 'Started', data: { contentLength: 200 } })
      send(50)
      send(150)
      onEvent({ event: 'Finished' })
      expect(updateState.get().phase).toBe('installing')
      return true
    })
    await installUpdate()
    expect(seen).toEqual([50, 25, 100])
    expect(install.mock.calls[0][0]).toEqual({
      version: '1.0.10',
      urls: ['https://a.test/x.exe'],
      signature: 's',
    })
  })

  it('can be cancelled and tried again', async () => {
    install.mockResolvedValueOnce(false)
    await installUpdate()
    expect(updateState.get()).toMatchObject({ open: false, phase: 'offered' })
    install.mockRejectedValueOnce(new Error('no way'))
    await installUpdate()
    expect(updateState.get().phase).toBe('failed')
    install.mockResolvedValueOnce(true)
    await installUpdate()
    expect(install).toHaveBeenCalledTimes(3)
    expect(cancelUpdateDownload).not.toHaveBeenCalled()
  })
})
