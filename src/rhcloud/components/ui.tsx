import { CircularProgress, Switch } from '@mui/material'
import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  useId,
  useState,
} from 'react'

import { useThemeMode } from '@/services/states'

import { SIZE, useRhTokens } from '../theme'

export const Card = ({
  children,
  style,
  label,
}: {
  children: ReactNode
  style?: CSSProperties
  label?: string
}) => {
  const t = useRhTokens()
  return (
    <section
      aria-label={label}
      className="rh-surface"
      style={{
        boxSizing: 'border-box',
        padding: SIZE.pad,
        borderRadius: SIZE.radius,
        background: t.surface,
        border: `1px solid ${t.border}`,
        ...style,
      }}
    >
      {children}
    </section>
  )
}

export const PageHeader = ({
  title,
  actions,
}: {
  title: string
  actions?: ReactNode
}) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      flexWrap: 'wrap',
      minHeight: SIZE.control,
      marginBottom: SIZE.gap,
    }}
  >
    <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{title}</h1>
    {actions}
  </div>
)

export const SwitchRow = ({
  title,
  description,
  checked,
  disabled,
  onChange,
  divider,
}: {
  title: string
  description?: ReactNode
  checked: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
  divider?: boolean
}) => {
  const t = useRhTokens()
  return (
    <label
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 16,
        minHeight: SIZE.row,
        borderBottom: divider ? `1px solid ${t.divider}` : undefined,
        cursor: disabled ? 'default' : 'pointer',
      }}
    >
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>
          {title}
        </span>
        {description && (
          <span style={{ display: 'block', fontSize: 13, color: t.text2 }}>
            {description}
          </span>
        )}
      </span>
      <Switch
        checked={checked}
        disabled={disabled}
        onChange={(_, value) => onChange(value)}
        slotProps={{ input: { 'aria-label': title } }}
      />
    </label>
  )
}

/** Equal-width options with a highlight that slides to the chosen one. */
export const Segmented = <T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string }[]
  value: string | undefined
  onChange: (value: T) => unknown
}) => {
  const t = useRhTokens()
  // Move at once instead of waiting for the core or the config file to answer.
  const [pending, setPending] = useState<T | null>(null)
  const shown = pending ?? value
  const index = options.findIndex((option) => option.value === shown)

  const choose = async (next: T) => {
    if (next === shown) return
    setPending(next)
    try {
      await onChange(next)
    } finally {
      setPending(null)
    }
  }

  return (
    <div
      role="group"
      aria-label={label}
      className="rh-surface"
      style={{
        position: 'relative',
        display: 'grid',
        gridTemplateColumns: `repeat(${options.length}, minmax(72px, 1fr))`,
        width: 'fit-content',
        height: SIZE.control,
        boxSizing: 'border-box',
        padding: 3,
        borderRadius: SIZE.controlRadius,
        background: t.track,
      }}
    >
      {index >= 0 && (
        <span
          aria-hidden="true"
          className="rh-thumb"
          style={{
            position: 'absolute',
            top: 3,
            bottom: 3,
            left: 3,
            width: `calc((100% - 6px) / ${options.length})`,
            borderRadius: SIZE.controlRadius - 3,
            background: t.surface,
            boxShadow: '0 1px 2px rgba(15,35,60,0.12)',
            transform: `translateX(${index * 100}%)`,
          }}
        />
      )}
      {options.map((option, i) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={i === index}
          className="rh-press"
          onClick={() => void choose(option.value)}
          style={{
            position: 'relative',
            padding: '0 14px',
            border: 0,
            font: 'inherit',
            fontSize: 14,
            fontWeight: i === index ? 600 : 400,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            background: 'transparent',
            color: i === index ? t.link : t.text2,
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

type Variant = 'primary' | 'secondary' | 'danger'

export const Button = ({
  variant = 'secondary',
  loading,
  children,
  style,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  loading?: boolean
}) => {
  const t = useRhTokens()
  const look: Record<Variant, CSSProperties> = {
    primary: { border: 0, background: t.primary, color: t.onPrimary },
    secondary: {
      border: `1px solid ${t.inputBorder}`,
      background: t.surface,
      color: t.text,
    },
    danger: {
      border: `1px solid ${t.badBorder}`,
      background: t.surface,
      color: t.bad,
    },
  }
  return (
    <button
      type="button"
      className="rh-press"
      disabled={disabled || loading}
      {...rest}
      style={{
        height: SIZE.button,
        padding: '0 16px',
        borderRadius: SIZE.controlRadius,
        font: 'inherit',
        fontSize: 14,
        fontWeight: 600,
        cursor: disabled || loading ? 'default' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        ...look[variant],
        ...style,
      }}
    >
      {loading && <CircularProgress size={16} color="inherit" />}
      {children}
    </button>
  )
}

export const LinkButton = ({
  children,
  onClick,
  style,
}: {
  children: ReactNode
  onClick: () => void
  style?: CSSProperties
}) => {
  const t = useRhTokens()
  return (
    <button
      type="button"
      className="rh-link"
      onClick={onClick}
      style={{
        border: 0,
        padding: 0,
        background: 'transparent',
        font: 'inherit',
        fontSize: 14,
        fontWeight: 600,
        color: t.link,
        cursor: 'pointer',
        ...style,
      }}
    >
      {children}
    </button>
  )
}

/** A list to pick one from. */
export const RadioList = <T extends string | number>({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string; disabled?: boolean }[]
  value: T | null
  disabled?: boolean
  onChange: (value: T) => void
}) => {
  const t = useRhTokens()
  const mode = useThemeMode()
  const groupId = useId()
  return (
    <div
      role="radiogroup"
      aria-label={label}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        colorScheme: mode,
      }}
    >
      {options.map((option) => {
        const off = disabled || option.disabled
        const checked = option.value === value
        return (
          <label
            key={option.value}
            className="rh-surface"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              minHeight: 44,
              boxSizing: 'border-box',
              padding: '8px 14px',
              borderRadius: SIZE.controlRadius,
              border: `1px solid ${checked ? t.primary : t.inputBorder}`,
              cursor: off ? 'default' : 'pointer',
              opacity: off ? 0.6 : 1,
            }}
          >
            <input
              type="radio"
              name={groupId}
              checked={checked}
              disabled={off}
              onChange={() => onChange(option.value)}
              style={{
                width: 16,
                height: 16,
                margin: 0,
                accentColor: t.primary,
              }}
            />
            {option.label}
          </label>
        )
      })}
    </div>
  )
}
