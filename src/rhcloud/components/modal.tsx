import { Dialog } from '@mui/material'
import type { ReactNode } from 'react'

import { useWindowDecorations } from '@/hooks/use-window'

import { FONT_STACK, SIZE, useRhTokens } from '../theme'

/** The app's own title bar is dimmed but not blocked: the window can still be moved, hidden and closed. */
const TITLE_BAR = 36

/** A dialog in the look of the cards. While `locked` it can't be closed. */
export const Modal = ({
  open,
  title,
  onClose,
  locked,
  width = 460,
  footer,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  locked?: boolean
  width?: number
  footer?: ReactNode
  children: ReactNode
}) => {
  const t = useRhTokens()
  const { decorated } = useWindowDecorations()
  const top = decorated === false ? TITLE_BAR : 0
  return (
    <Dialog
      open={open}
      onClose={locked ? undefined : onClose}
      aria-label={title}
      style={{ top }}
      slotProps={{
        backdrop: {
          className: 'rh-backdrop',
          style: { top, background: 'rgba(8,18,30,0.38)' },
        },
        paper: {
          elevation: 0,
          style: {
            width,
            maxWidth: 'calc(100% - 48px)',
            maxHeight: 'calc(100% - 48px)',
            margin: 24,
            borderRadius: SIZE.radius,
            overflow: 'hidden',
          },
        },
      }}
    >
      {/* The theme gives every dialog its own color; this layer covers it. */}
      <div
        className="rh-surface"
        style={{
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          boxSizing: 'border-box',
          borderRadius: SIZE.radius,
          border: `1px solid ${t.border}`,
          background: t.surface,
          color: t.text,
          fontFamily: FONT_STACK,
          fontSize: 14,
          lineHeight: 1.6,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: `16px ${SIZE.pad}px 8px`,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{title}</h2>
          {!locked && (
            <button
              type="button"
              aria-label="关闭"
              className="rh-link"
              onClick={onClose}
              style={{
                display: 'flex',
                padding: 4,
                border: 0,
                background: 'transparent',
                color: t.text2,
                cursor: 'pointer',
              }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            minHeight: 0,
            overflowY: 'auto',
            padding: `4px ${SIZE.pad}px ${SIZE.pad}px`,
          }}
        >
          {children}
        </div>
        {footer && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 12,
              padding: `12px ${SIZE.pad}px 16px`,
              borderTop: `1px solid ${t.divider}`,
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </Dialog>
  )
}
