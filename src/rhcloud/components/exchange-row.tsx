import { useState } from 'react'

import { rhcloudOpenExchange } from '@/services/cmds'
import { showNotice } from '@/services/notice-service'

import { SIZE, useRhTokens } from '../theme'

import { LinkButton } from './ui'

/** The exchange in a window of its own, over a way that needs no plan (src-tauri/src/rhcloud/channel.rs). */
export const ExchangeRow = () => {
  const t = useRhTokens()
  const [opening, setOpening] = useState(false)
  const open = async () => {
    setOpening(true)
    try {
      await rhcloudOpenExchange()
    } catch (error) {
      console.warn('[rhcloud] the exchange did not open', error)
      showNotice.error('暂时打不开欧易，请稍后再试')
    } finally {
      setOpening(false)
    }
  }
  return (
    <div
      style={{
        flexShrink: 0,
        display: 'flex',
        justifyContent: 'space-between',
        gap: 12,
        padding: '8px 14px',
        borderRadius: SIZE.radius,
        border: `1px solid ${t.border}`,
      }}
    >
      <span style={{ fontWeight: 600 }}>打开欧易（无需套餐）</span>
      {opening ? (
        <span style={{ color: t.text2 }}>正在连接…</span>
      ) : (
        <LinkButton onClick={() => void open()}>打开</LinkButton>
      )}
    </div>
  )
}
