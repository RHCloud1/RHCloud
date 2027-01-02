import { useState } from 'react'

import { rhcloudOpenExchange } from '@/services/cmds'
import { showNotice } from '@/services/notice-service'

import { SIZE, useRhTokens } from '../theme'

import { LinkButton } from './ui'

const EXCHANGES = [
  { id: 'okx', name: '欧易' },
  { id: 'binance', name: '币安' },
]

/** The exchanges in windows of their own, over a way that needs no plan (src-tauri/src/rhcloud/channel.rs). */
export const ExchangeCard = () => {
  const t = useRhTokens()
  const [opening, setOpening] = useState<string | null>(null)
  const open = async (id: string, name: string) => {
    if (opening) return
    setOpening(id)
    try {
      await rhcloudOpenExchange(id)
    } catch (error) {
      console.warn('[rhcloud] the exchange did not open', error)
      showNotice.error(`暂时打不开${name}，请稍后再试`)
    } finally {
      setOpening(null)
    }
  }
  return (
    <div
      style={{
        flexShrink: 0,
        padding: '8px 14px',
        borderRadius: SIZE.radius,
        border: `1px solid ${t.border}`,
      }}
    >
      <div style={{ display: 'flex', gap: 18 }}>
        <span style={{ flex: 1, fontWeight: 600 }}>去买 USDT</span>
        {EXCHANGES.map(({ id, name }) =>
          opening === id ? (
            <span key={id} style={{ color: t.text2 }}>
              正在连接…
            </span>
          ) : (
            <LinkButton key={id} onClick={() => void open(id, name)}>
              打开{name}
            </LinkButton>
          ),
        )}
      </div>
      <div style={{ marginTop: 4, fontSize: 13, color: t.text2 }}>
        没有套餐也能用。注册时请选择自己所在的国家或地区。
      </div>
    </div>
  )
}
