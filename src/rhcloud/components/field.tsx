import { type InputHTMLAttributes, type ReactNode, useId } from 'react'

import { useRhTokens } from '../theme'

/** A labelled input; `trailing` stands next to it, `error` below. */
export const Field = ({
  label,
  error,
  trailing,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string
  error?: string
  trailing?: ReactNode
}) => {
  const t = useRhTokens()
  const id = useId()
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        fontSize: 14,
        fontWeight: 600,
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div style={{ display: 'flex', gap: 10 }}>
        <input
          {...input}
          id={id}
          aria-invalid={Boolean(error)}
          style={{
            flex: 1,
            minWidth: 0,
            height: 44,
            boxSizing: 'border-box',
            padding: '0 14px',
            borderRadius: 10,
            border: `1px solid ${error ? t.bad : t.inputBorder}`,
            font: 'inherit',
            fontWeight: 400,
            fontSize: 15,
            color: t.text,
            background: t.surface,
            outlineColor: t.primary,
          }}
        />
        {trailing}
      </div>
      {error && (
        <span
          role="alert"
          className="rh-fade"
          style={{ fontSize: 13, fontWeight: 400, color: t.bad }}
        >
          {error}
        </span>
      )}
    </div>
  )
}
