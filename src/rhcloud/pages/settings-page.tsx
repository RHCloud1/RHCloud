import { useLockFn } from 'ahooks'
import { type ReactNode, useState } from 'react'
import { useNavigate } from 'react-router'

import { useServiceInstaller } from '@/hooks/use-service-installer'
import { useServiceUninstaller } from '@/hooks/use-service-uninstaller'
import { useSystemState } from '@/hooks/use-system-state'
import { useVerge } from '@/hooks/use-verge'
import { showNotice } from '@/services/notice-service'
import { version } from '@root/package.json'

import {
  Button,
  Card,
  LinkButton,
  PageHeader,
  Segmented,
  SwitchRow,
} from '../components/ui'
import { useCloud } from '../hooks'
import { storage } from '../storage'
import { SIZE, useRhTokens } from '../theme'
import { checkForUpdate, openUpdate, updateState } from '../update'

const THEMES = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' },
] as const

const Section = ({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) => {
  const t = useRhTokens()
  return (
    <Card label={title} style={{ paddingTop: SIZE.pad - 4, paddingBottom: 4 }}>
      <h2
        style={{
          margin: 0,
          fontSize: 13,
          fontWeight: 600,
          color: t.text2,
        }}
      >
        {title}
      </h2>
      {children}
    </Card>
  )
}

const Row = ({
  title,
  children,
  divider,
}: {
  title: ReactNode
  children: ReactNode
  divider?: boolean
}) => {
  const t = useRhTokens()
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        minHeight: SIZE.row,
        borderBottom: divider ? `1px solid ${t.divider}` : undefined,
      }}
    >
      <div style={{ fontSize: 15, minWidth: 0 }}>{title}</div>
      {children}
    </div>
  )
}

const SettingsPage = () => {
  const t = useRhTokens()
  const { verge, patchVerge } = useVerge()
  const { runState, isServiceMode } = useSystemState()
  const { installServiceAndRestartCore } = useServiceInstaller()
  const { uninstallServiceAndStartSidecar } = useServiceUninstaller()
  const { logout } = useCloud()
  const navigate = useNavigate()

  const patch = (value: Partial<IVergeConfig>) =>
    patchVerge(value).catch((error) => showNotice.error(error))

  const install = useLockFn(async () => {
    await installServiceAndRestartCore().catch(() => {})
  })
  const uninstall = useLockFn(async () => {
    await uninstallServiceAndStartSidecar().catch((error) =>
      showNotice.error(error),
    )
  })
  const onLogout = useLockFn(logout)
  const { update } = updateState.useValue()
  const [checking, setChecking] = useState(false)
  const onCheckUpdate = useLockFn(async () => {
    setChecking(true)
    await checkForUpdate()
    setChecking(false)
  })

  const themeMode = verge?.theme_mode ?? 'system'

  return (
    <>
      <PageHeader title="设置" />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: SIZE.gap,
          maxWidth: 760,
        }}
      >
        <Section title="常规">
          <SwitchRow
            title="开机自动启动"
            checked={Boolean(verge?.enable_auto_launch)}
            onChange={(value) => void patch({ enable_auto_launch: value })}
            divider
          />
          <SwitchRow
            title="启动时隐藏窗口"
            description="开机启动后只在托盘显示图标"
            checked={Boolean(verge?.enable_silent_start)}
            onChange={(value) => void patch({ enable_silent_start: value })}
            divider
          />
          <Row title="外观">
            <Segmented
              label="外观"
              options={THEMES}
              value={themeMode}
              onChange={(value) => patch({ theme_mode: value })}
            />
          </Row>
        </Section>

        <Section title="TUN 服务">
          <Row
            title={
              <>
                <div>
                  服务状态：
                  <span
                    key={String(runState.serviceUsable)}
                    className="rh-fade"
                    style={{
                      fontWeight: 600,
                      color: runState.serviceUsable ? t.ok : t.text2,
                    }}
                  >
                    {runState.serviceUsable
                      ? isServiceMode
                        ? '运行中'
                        : '已安装'
                      : '未安装'}
                  </span>
                </div>
                <div style={{ fontSize: 13, color: t.text2 }}>
                  TUN 模式需要以系统服务运行核心
                </div>
              </>
            }
          >
            {runState.serviceUsable ? (
              <Button onClick={uninstall} style={{ width: 112 }}>
                卸载服务
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={install}
                style={{ width: 112 }}
              >
                安装服务
              </Button>
            )}
          </Row>
        </Section>

        <Section title="账户">
          <Row
            title={
              <>
                <div>{storage.session?.email ?? ''}</div>
                <LinkButton
                  onClick={() => navigate('/account')}
                  style={{ fontSize: 13 }}
                >
                  打开用户中心 ›
                </LinkButton>
              </>
            }
          >
            <Button variant="danger" onClick={onLogout} style={{ width: 112 }}>
              退出登录
            </Button>
          </Row>
        </Section>

        <Section title="关于">
          <Row
            title={
              <>
                <div>版本 {version}</div>
                {update && (
                  <div style={{ fontSize: 13, color: t.link }}>
                    有新版本 {update.version}
                  </div>
                )}
              </>
            }
          >
            {update ? (
              <Button
                variant="primary"
                onClick={openUpdate}
                style={{ width: 112 }}
              >
                更新
              </Button>
            ) : (
              <Button
                loading={checking}
                onClick={onCheckUpdate}
                style={{ width: 112 }}
              >
                检查更新
              </Button>
            )}
          </Row>
        </Section>
      </div>
    </>
  )
}

export default SettingsPage
