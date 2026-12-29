import { cancelUpdateDownload, rhcloudInstallUpdate } from '@/services/cmds'
import { showNotice } from '@/services/notice-service'
import { version as currentVersion } from '@root/package.json'

import { updateDomainStatus, updateDomainStatusIfDue } from './request'
import { createState } from './state'
import { storage } from './storage'

/*
 * New versions of this app. The panel's server lists them together with its domains, and the
 * package comes from the user's own download site; no GitHub involved.
 */

export interface AppUpdate {
  version: string
  notes: string
  /** Bytes. */
  size: number
  urls: string[]
  signature: string
}

const VERSION = /^\d+(\.\d+)+$/

const isNewer = (version: string, than: string) => {
  const [a, b] = [version, than].map((text) => text.split('.').map(Number))
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0)
    if (difference !== 0) return difference > 0
  }
  return false
}

/** Null when `text` offers nothing newer than `current`. */
export const parseUpdate = (
  text: string,
  current: string,
): AppUpdate | null => {
  let item: any
  try {
    item = JSON.parse(text)?.apps?.windows
  } catch {
    return null
  }
  if (typeof item?.version !== 'string' || !VERSION.test(item.version))
    return null
  if (typeof item.signature !== 'string' || !Array.isArray(item.urls))
    return null
  const urls = (item.urls as unknown[]).filter(
    (url): url is string =>
      typeof url === 'string' && url.startsWith('https://'),
  )
  if (urls.length === 0 || !isNewer(item.version, current)) return null
  return {
    version: item.version,
    notes: typeof item.notes === 'string' ? item.notes : '',
    size: Number(item.size) || 0,
    urls,
    signature: item.signature,
  }
}

type Phase = 'offered' | 'downloading' | 'installing' | 'failed'

export const updateState = createState<{
  update: AppUpdate | null
  open: boolean
  phase: Phase
  percent: number
}>({ update: null, open: false, phase: 'offered', percent: 0 })

const isBusy = () => {
  const { phase } = updateState.get()
  return phase === 'downloading' || phase === 'installing'
}

const readUpdate = () => {
  const update = parseUpdate(storage.domainStatus, currentVersion)
  if (!isBusy()) updateState.set({ update })
  return updateState.get().update
}

export const openUpdate = () => {
  const { update } = updateState.get()
  if (!update) return
  storage.announcedUpdate = update.version
  updateState.set(isBusy() ? { open: true } : { open: true, phase: 'offered' })
}

export const closeUpdate = () => updateState.set({ open: false })

/** Speaks up once for each version. After that the user finds it in the settings. */
export const lookForUpdate = async () => {
  await updateDomainStatusIfDue()
  const update = readUpdate()
  if (update && storage.announcedUpdate !== update.version) openUpdate()
}

/** For the button: always tells what came out. */
export const checkForUpdate = async () => {
  const reached = await updateDomainStatus()
  if (readUpdate()) openUpdate()
  else if (reached) showNotice.success('已经是最新版本')
  else showNotice.error('暂时检查不了更新，请稍后再试')
}

/** Ends with the app being closed by the installer, which then starts the new version. */
export const installUpdate = async () => {
  const { update } = updateState.get()
  if (!update || isBusy()) return
  const { version, urls, signature, size } = update
  updateState.set({ phase: 'downloading', percent: 0 })
  let received = 0
  try {
    const installing = await rhcloudInstallUpdate(
      { version, urls, signature },
      (event) => {
        // The next domain starts from the beginning.
        if (event.event === 'Started') received = 0
        if (event.event === 'Progress') received += event.data.chunkLength
        if (event.event === 'Finished') updateState.set({ phase: 'installing' })
        const percent =
          size > 0 ? Math.min(100, Math.floor((received / size) * 100)) : 0
        if (percent !== updateState.get().percent) updateState.set({ percent })
      },
    )
    if (!installing) updateState.set({ open: false, phase: 'offered' })
  } catch (error) {
    console.warn('[rhcloud] cannot update', error)
    updateState.set({ phase: 'failed' })
  }
}

export const cancelUpdate = () => void cancelUpdateDownload()
