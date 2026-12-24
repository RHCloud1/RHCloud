import type { FormEventHandler, ReactNode } from 'react'

import logo from '@/assets/image/rhcloud-logo.png'

import { useRhTokens } from '../theme'

/** The brand on the left, a form on the right: login and registration. */
export const AuthLayout = ({
  title,
  hint,
  onSubmit,
  children,
}: {
  title: string
  hint: string
  onSubmit: FormEventHandler
  children: ReactNode
}) => {
  const t = useRhTokens()
  return (
    <div
      className="rh-fade"
      style={{ display: 'flex', flex: 1, minHeight: 0, background: t.surface }}
    >
      <div
        data-tauri-drag-region="true"
        style={{
          width: '44%',
          maxWidth: 460,
          flexShrink: 0,
          boxSizing: 'border-box',
          padding: 40,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 16,
          background: t.bg,
          borderRight: `1px solid ${t.border}`,
        }}
      >
        <img
          src={logo}
          alt="RHCloud"
          style={{
            width: '78%',
            maxWidth: 300,
            aspectRatio: '514 / 343',
            objectFit: 'contain',
          }}
        />
        <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: 0.3 }}>
          RHCloud
        </div>
        <div style={{ fontSize: 14, color: t.text2 }}>
          登录后自动同步你的套餐和节点
        </div>
      </div>

      <form
        onSubmit={onSubmit}
        className="rh-page"
        style={{
          flex: 1,
          boxSizing: 'border-box',
          padding: '48px clamp(32px, 9vw, 96px) 32px',
          display: 'flex',
          flexDirection: 'column',
          // Centered as long as it fits, and still scrollable to the top when it doesn't.
          justifyContent: 'safe center',
          gap: 18,
          overflowY: 'auto',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            marginBottom: 8,
          }}
        >
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700 }}>{title}</h1>
          <p style={{ margin: 0, fontSize: 14, color: t.text2 }}>{hint}</p>
        </div>
        {children}
      </form>
    </div>
  )
}
