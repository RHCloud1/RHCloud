import { useLockFn } from 'ahooks'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'

import { useProxySelection } from '@/hooks/use-proxy-selection'
import { useSystemProxyState } from '@/hooks/use-system-proxy-state'
import { useSystemState } from '@/hooks/use-system-state'
import { useVerge } from '@/hooks/use-verge'
import {
  useAppRefreshers,
  useClashConfigData,
  useProxiesData,
} from '@/providers/app-data-context'
import { patchClashMode } from '@/services/cmds'
import { showNotice } from '@/services/notice-service'
import { requestService } from '@/services/service-request'
import { getRecord, type ProxyGroupView } from '@/types/proxy-view'

import { resetAccount } from './account-model'
import { subscriptionStatus, updateDomainStatusIfDue } from './api'
import {
  cloudState,
  refreshInfo,
  reloadCloudState,
  runSync,
} from './cloud-state'
import { resetGift, resumeGiftOrder } from './gift-model'
import { hasFreshSession, storage } from './storage'
import { resetStore } from './store-model'
import { hasProfile, signOut } from './sync'

const AUTO_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000
const RETURN_RELOAD_MS = 10_000

const endSession = async () => {
  await signOut()
  resetStore()
  resetAccount()
  resetGift()
  reloadCloudState()
}

export const useCloud = () => {
  const snapshot = cloudState.useValue()
  const navigate = useNavigate()

  const logout = useCallback(async () => {
    await endSession()
    navigate('/login', { replace: true })
  }, [navigate])

  const status = snapshot.info ? subscriptionStatus(snapshot.info) : null
  return { ...snapshot, status, sync: runSync, refreshInfo, logout }
}

/** Goes to the login page as soon as any request finds out that the login is over. */
export const useExpiredSession = () => {
  const { expired, logout } = useCloud()
  useEffect(() => {
    if (!expired) return
    void logout().then(() => showNotice.info('登录已过期，请重新登录'))
  }, [expired, logout])
}

/** Keeps the profile fresh: syncs on start when stale or missing, then daily. */
export const useAutoSync = () => {
  useEffect(() => {
    const check = async () => {
      if (!hasFreshSession()) return
      void updateDomainStatusIfDue()
      const due =
        Date.now() - storage.lastSyncAt > AUTO_SYNC_INTERVAL_MS ||
        !(await hasProfile().catch(() => true))
      if (due) void runSync()
    }
    void check()
    void resumeGiftOrder()
    const timer = window.setInterval(() => void check(), 5 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [])
}

/** Loads when a page opens and again when the user comes back to the window, maybe from paying. */
export const useReloadOnReturn = (load: () => Promise<void>) => {
  useEffect(() => {
    let last = 0
    const reload = () => {
      if (Date.now() - last < RETURN_RELOAD_MS) return
      last = Date.now()
      void load()
    }
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [load])
}

/** The last value there was, so that a dialog keeps its content while it fades out. */
export const useLast = <T>(value: T | null) => {
  const [last, setLast] = useState(value)
  if (value !== null && value !== last) setLast(value)
  return value ?? last
}

export interface CurrentNode {
  group: ProxyGroupView
  /** What the main group points at (a node or a sub-group such as 自动选择). */
  selected: string
  /** The node traffic actually leaves through, after following sub-groups. */
  node: string
  type: string
  delay: number
}

const lastDelay = (history: { delay: number }[] | undefined) =>
  history && history.length > 0 ? history[history.length - 1].delay : -1

/** Selector groups users pick nodes in; the panel template puts the main one first. */
export const useNodeGroups = () => {
  const { proxyView } = useProxiesData()
  return useMemo(() => {
    const groups = (proxyView?.groups ?? []).filter((group) => !group.hidden)
    const findGroup = (name: string) =>
      groups.find((group) => group.name === name)

    const main = groups.find((group) => group.type === 'Selector') ?? groups[0]
    let current: CurrentNode | null = null
    if (proxyView && main?.now) {
      let name = main.now
      let type = ''
      let delay = -1
      const seen = new Set<string>()
      for (;;) {
        const sub = findGroup(name)
        if (!sub?.now || seen.has(name)) break
        seen.add(name)
        name = sub.now
      }
      const member = groups
        .flatMap((group) => group.members)
        .find((ref) => ref.kind === 'node' && ref.name === name)
      if (member?.kind === 'node') {
        const record = getRecord(proxyView, member.recordId)
        type = record?.type ?? ''
        delay = lastDelay(record?.history)
      }
      current = { group: main, selected: main.now, node: name, type, delay }
    }
    return { proxyView, groups, main, current }
  }, [proxyView])
}

/**
 * The nodes page only lists real nodes, so a main group still pointing at a sub-group
 * from the panel template (自动选择 / 故障转移) is moved to the first node.
 */
export const useMainSelectsNode = () => {
  const { main } = useNodeGroups()
  const { refreshProxy } = useAppRefreshers()
  const onSuccess = useCallback(() => void refreshProxy(), [refreshProxy])
  const { changeProxy } = useProxySelection({ onSuccess })
  const mainName = main?.type === 'Selector' ? main.name : undefined
  const now = main?.now ?? undefined
  const nodes = (main?.members ?? []).filter((ref) => ref.kind === 'node')
  const firstNode = nodes[0]?.name
  const onNode = nodes.some((ref) => ref.name === now)

  useEffect(() => {
    if (!mainName || !firstNode || onNode) return
    changeProxy(mainName, firstNode, now)
  }, [mainName, firstNode, onNode, now, changeProxy])
}

export const PROXY_MODES = [
  { value: 'rule', label: '规则' },
  { value: 'global', label: '全局' },
] as const

export const useClashMode = () => {
  const { clashConfig } = useClashConfigData()
  const { refreshClashConfig } = useAppRefreshers()
  const setMode = useLockFn(async (mode: string) => {
    try {
      await patchClashMode(mode)
      await refreshClashConfig()
    } catch (error) {
      showNotice.error(error)
    }
  })
  return { mode: clashConfig?.mode?.toLowerCase(), setMode }
}

/**
 * Global mode routes through mihomo's GLOBAL group, which the UI never shows, so keep it
 * pointed at the main group; otherwise a node picked on the nodes page would be ignored.
 */
export const useGlobalFollowsMain = () => {
  const { clashConfig } = useClashConfigData()
  const { proxyView, main } = useNodeGroups()
  const { refreshProxy } = useAppRefreshers()
  const onSuccess = useCallback(() => void refreshProxy(), [refreshProxy])
  const { changeProxy } = useProxySelection({ onSuccess })
  const mode = clashConfig?.mode?.toLowerCase()
  const globalName = proxyView?.global?.name
  const globalNow = proxyView?.global?.now ?? undefined
  const mainName = main?.name

  useEffect(() => {
    if (mode !== 'global' || !globalName || !mainName || globalNow === mainName)
      return
    changeProxy(globalName, mainName, globalNow)
  }, [mode, globalName, globalNow, mainName, changeProxy])
}

/** System proxy and TUN switches with the same guards Verge uses. */
export const useConnection = () => {
  const { verge, mutateVerge, patchVerge } = useVerge()
  const { indicator: systemProxyOn, toggleSystemProxy } = useSystemProxyState()
  const { runState, isTunModeAvailable, isLoading } = useSystemState()
  const tunOn = Boolean(verge?.enable_tun_mode && isTunModeAvailable)

  const setSystemProxy = useCallback(
    async (value: boolean) => {
      if (value && !isLoading && runState.mode === 'NotRunning') {
        showNotice.error('核心还没有启动，请稍后再试')
        return
      }
      try {
        await toggleSystemProxy(value)
      } catch (error) {
        showNotice.error(error)
      }
    },
    [isLoading, runState.mode, toggleSystemProxy],
  )

  const setTun = useCallback(
    async (value: boolean) => {
      if (value && !isTunModeAvailable) {
        requestService({
          reason: 'tunNeedsService',
          restore: { enable_tun_mode: true },
        })
        return
      }
      mutateVerge(
        (prev) => (prev ? { ...prev, enable_tun_mode: value } : prev),
        false,
      )
      try {
        await patchVerge({ enable_tun_mode: value })
      } catch (error) {
        showNotice.error(error)
      }
    },
    [isTunModeAvailable, mutateVerge, patchVerge],
  )

  return {
    systemProxyOn,
    tunOn,
    connected: systemProxyOn || tunOn,
    tunAvailable: isTunModeAvailable,
    serviceUsable: runState.serviceUsable,
    setSystemProxy,
    setTun,
  }
}
