import { useLockFn } from 'ahooks'
import { type ReactNode, useEffect, useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router'

import logo from '@/assets/image/rhcloud-logo.png'
import { useTrafficData } from '@/hooks/use-traffic-data'
import { useVisibility } from '@/hooks/use-visibility'
import parseTraffic from '@/utils/parse-traffic'
import { version } from '@root/package.json'

import { CheckoutDialog } from '../components/checkout-dialog'
import { ConfirmDialog } from '../components/confirm-dialog'
import { GiftCardDialog } from '../components/gift-card-dialog'
import { StageDialog } from '../components/stage-dialog'
import { TicketDialog } from '../components/ticket-dialog'
import { LinkButton } from '../components/ui'
import { UpdateDialog } from '../components/update-dialog'
import {
  useAutoSync,
  useExpiredSession,
  useGlobalFollowsMain,
  useMainSelectsNode,
} from '../hooks'
import { hasFreshSession, storage } from '../storage'
import { openPanel, renewStaleSession } from '../sync'
import { useRhTokens } from '../theme'
import { openUpdate, updateState } from '../update'

const icon = (paths: ReactNode) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {paths}
  </svg>
)

const NAV_HEIGHT = 44
const NAV_GAP = 6
const NAV_ITEMS = [
  {
    to: '/',
    label: '首页',
    icon: icon(
      <>
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V21h14V9.5" />
      </>,
    ),
  },
  {
    to: '/nodes',
    label: '节点',
    icon: icon(
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18" />
        <path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18" />
      </>,
    ),
  },
  {
    to: '/store',
    label: '套餐',
    icon: icon(
      <>
        <path d="M6 7h12l1 14H5L6 7Z" />
        <path d="M9 10V6a3 3 0 0 1 6 0v4" />
      </>,
    ),
  },
  {
    to: '/account',
    label: '账户',
    icon: icon(
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </>,
    ),
  },
  {
    to: '/settings',
    label: '设置',
    icon: icon(
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1" />
      </>,
    ),
  },
]

const SpeedRow = ({ label, value }: { label: string; value: number }) => {
  const t = useRhTokens()
  const [num, unit] = parseTraffic(value)
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
      <span>{label}</span>
      <span style={{ fontVariantNumeric: 'tabular-nums', color: t.text }}>
        {num} {unit}/s
      </span>
    </div>
  )
}

/** Sidebar + content for signed-in screens; anyone without a session lands on /login. */
export const AppLayout = () => {
  const openWebsite = useLockFn(() => openPanel('dashboard'))
  const t = useRhTokens()
  const visible = useVisibility()
  const { pathname } = useLocation()
  const { update } = updateState.useValue()
  const navIndex = NAV_ITEMS.findIndex((item) => item.to === pathname)
  const {
    response: { data: traffic },
  } = useTrafficData({ enabled: visible })
  useAutoSync()
  useExpiredSession()
  useGlobalFollowsMain()
  useMainSelectsNode()
  const [renewing, setRenewing] = useState(
    () => !hasFreshSession() && Boolean(storage.session?.password),
  )
  useEffect(() => {
    if (renewing) void renewStaleSession().finally(() => setRenewing(false))
  }, [renewing])

  if (renewing)
    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 14,
          color: t.text2,
        }}
      >
        正在登录…
      </div>
    )
  if (!hasFreshSession()) return <Navigate to="/login" replace />

  return (
    <div className="rh-fade" style={{ display: 'flex', flex: 1, minHeight: 0 }}>
      <nav
        aria-label="主导航"
        className="rh-surface"
        style={{
          width: 208,
          flexShrink: 0,
          boxSizing: 'border-box',
          padding: '20px 14px 18px',
          display: 'flex',
          flexDirection: 'column',
          background: t.side,
          borderRight: `1px solid ${t.border}`,
        }}
      >
        <div
          data-tauri-drag-region="true"
          style={{
            display: 'flex',
            alignItems: 'center',
            padding: '4px 8px 28px',
          }}
        >
          <button
            type="button"
            className="rh-link"
            title="打开官网"
            onClick={() => void openWebsite()}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              border: 0,
              padding: 0,
              background: 'transparent',
              font: 'inherit',
              color: 'inherit',
              cursor: 'pointer',
            }}
          >
            <img
              src={logo}
              alt=""
              style={{ width: 44, height: 27, objectFit: 'contain' }}
            />
            <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: 0.2 }}>
              RHCloud
            </span>
          </button>
        </div>
        <div
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            gap: NAV_GAP,
          }}
        >
          {navIndex >= 0 && (
            <span
              aria-hidden="true"
              className="rh-thumb"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: NAV_HEIGHT,
                borderRadius: 10,
                background: t.navActive,
                transform: `translateY(${navIndex * (NAV_HEIGHT + NAV_GAP)}px)`,
              }}
            />
          )}
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => (isActive ? '' : 'rh-nav-item')}
              style={({ isActive }) => ({
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                height: NAV_HEIGHT,
                padding: '0 14px',
                textDecoration: 'none',
                fontSize: 15,
                fontWeight: isActive ? 600 : 500,
                color: isActive ? t.navActiveText : t.text2,
              })}
            >
              {item.icon}
              {item.label}
            </NavLink>
          ))}
        </div>
        <div style={{ flexGrow: 1 }} />
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: '14px 10px 0',
            borderTop: `1px solid ${t.border}`,
            fontSize: 13,
            color: t.text2,
          }}
        >
          <SpeedRow label="上传" value={traffic?.up ?? 0} />
          <SpeedRow label="下载" value={traffic?.down ?? 0} />
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              paddingTop: 4,
              fontSize: 12,
            }}
          >
            <span>版本 {version}</span>
            {update && (
              <LinkButton onClick={openUpdate} style={{ fontSize: 12 }}>
                有新版本
              </LinkButton>
            )}
          </div>
        </div>
      </nav>
      <main
        // A new page is a new element: it starts at the top and plays the entrance.
        key={pathname}
        className="rh-page"
        style={{
          flex: 1,
          minWidth: 0,
          boxSizing: 'border-box',
          padding: '44px 28px 24px',
          overflowY: 'auto',
        }}
      >
        <Outlet />
      </main>
      {/* Here and not on a page: an order goes on while the user looks at something else. */}
      <CheckoutDialog />
      <GiftCardDialog />
      <TicketDialog />
      <StageDialog />
      <UpdateDialog />
      <ConfirmDialog />
    </div>
  )
}
