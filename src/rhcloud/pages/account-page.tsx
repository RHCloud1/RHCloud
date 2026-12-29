import { CircularProgress } from '@mui/material'
import dayjs from 'dayjs'
import { type ReactNode, useState } from 'react'
import { useNavigate } from 'react-router'

import parseTraffic from '@/utils/parse-traffic'

import {
  accountState,
  loadAccount,
  resetAccountSubscription,
} from '../account-model'
import type { SubscriptionInfo } from '../api'
import { PasswordDialog } from '../components/password-dialog'
import { Button, Card, LinkButton, PageHeader } from '../components/ui'
import { askConfirm } from '../confirm'
import { openGiftCard } from '../gift-model'
import { useCloud, useReloadOnReturn } from '../hooks'
import { storage } from '../storage'
import {
  isUnpaid,
  money,
  type Order,
  ORDER_CANCELLED,
  ORDER_DISCOUNTED,
  ORDER_PROCESSING,
  ORDER_UNPAID,
} from '../store'
import { SIZE, useRhTokens } from '../theme'
import { openTickets } from '../ticket-model'

const MAX_ORDERS = 10
const STATUS: Partial<Record<number, string>> = {
  [ORDER_UNPAID]: '待支付',
  [ORDER_PROCESSING]: '正在开通',
  [ORDER_CANCELLED]: '已取消',
  [ORDER_DISCOUNTED]: '已折抵',
}

const date = (seconds: number) => dayjs(seconds * 1000).format('YYYY-MM-DD')
const traffic = (bytes: number) => parseTraffic(bytes).join(' ')

const expiry = (seconds: number) => {
  if (seconds <= 0) return '长期有效'
  return seconds * 1000 <= Date.now()
    ? `已于 ${date(seconds)} 到期`
    : `${date(seconds)} 到期`
}

const planText = (info: SubscriptionInfo) =>
  [
    expiry(info.expiredAt),
    `已用 ${traffic(info.upload + info.download)} / ${
      info.transferEnable > 0 ? traffic(info.transferEnable) : '不限'
    }`,
  ].join(' · ')

const SummaryCard = ({
  label,
  value,
  detail,
  action,
}: {
  label: string
  value: string
  detail: string
  action: ReactNode
}) => {
  const t = useRhTokens()
  return (
    <Card
      label={label}
      style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
    >
      <div style={{ fontSize: 13, color: t.text2 }}>{label}</div>
      <div
        key={value}
        className="rh-fade"
        style={{
          fontSize: 26,
          fontWeight: 700,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </div>
      <div style={{ flexGrow: 1, fontSize: 13, color: t.text2 }}>{detail}</div>
      <div style={{ paddingTop: 10 }}>{action}</div>
    </Card>
  )
}

const OrderRow = ({ order }: { order: Order }) => {
  const t = useRhTokens()
  const navigate = useNavigate()
  const unpaid = isUnpaid(order)
  const status = STATUS[order.status] ?? '已完成'
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: SIZE.gap,
        minHeight: SIZE.row,
        borderTop: `1px solid ${t.divider}`,
        fontSize: 14,
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>
          {[order.planName, order.period?.label ?? '流量重置']
            .filter(Boolean)
            .join(' · ')}
        </div>
        <div style={{ fontSize: 13, color: t.text2 }}>
          {date(order.createdAt)}
        </div>
      </div>
      {/* Paid online and from the balance; credit for the old plan is not money spent here. */}
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>
        {money(order.due + order.balanceUsed)}
      </span>
      <span style={{ width: 72, textAlign: 'right', color: t.text2 }}>
        {unpaid ? (
          <LinkButton onClick={() => navigate('/store')}>{status} ›</LinkButton>
        ) : (
          status
        )}
      </span>
    </div>
  )
}

const ActionRow = ({
  title,
  description,
  divider,
  children,
}: {
  title: string
  description: string
  divider?: boolean
  children: ReactNode
}) => {
  const t = useRhTokens()
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: SIZE.gap,
        minHeight: 60,
        borderTop: divider ? `1px solid ${t.divider}` : undefined,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
        <div style={{ fontSize: 13, color: t.text2 }}>{description}</div>
      </div>
      {children}
    </div>
  )
}

const confirmReset = async () => {
  const confirmed = await askConfirm({
    title: '重置订阅链接',
    message:
      '订阅链接和节点凭证会全部更换，旧的立即失效。其他设备要重新更新订阅才能用。怀疑订阅泄露时再用。',
    confirmLabel: '重置',
    danger: true,
  })
  if (confirmed) void resetAccountSubscription()
}

/**
 * The user center. Invitations and the documents are rarely used and stay on the website, which the
 * logo links to.
 */
const AccountPage = () => {
  const t = useRhTokens()
  const navigate = useNavigate()
  const { account, orders, loading, error, working } = accountState.useValue()
  const { info } = useCloud()
  const [changing, setChanging] = useState(false)
  const [showOrders, setShowOrders] = useState(false)
  useReloadOnReturn(loadAccount)

  const hasPlan = info !== null && (info.planId > 0 || Boolean(info.planName))
  const failed = error && !loading
  // With everything on screen it is refreshed silently.
  const waiting = loading && (!account || !orders || Boolean(error))

  return (
    <>
      <PageHeader
        title="账户"
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {(waiting || working) && <CircularProgress size={18} />}
            <span style={{ fontSize: 14, color: t.text2 }}>
              {storage.session?.email ?? ''}
            </span>
          </div>
        }
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: SIZE.gap }}>
        {failed && (
          <Card
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: SIZE.gap,
            }}
          >
            <div role="alert" style={{ fontSize: 14, color: t.bad }}>
              {error}
            </div>
            <Button onClick={() => void loadAccount()}>重试</Button>
          </Card>
        )}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: SIZE.gap,
          }}
        >
          <SummaryCard
            label="账户余额"
            value={account ? money(account.balance) : '—'}
            detail="购买和续费套餐时自动抵扣"
            action={
              <Button variant="primary" onClick={() => openGiftCard()}>
                充值余额
              </Button>
            }
          />
          <SummaryCard
            label="套餐"
            value={
              info ? (hasPlan ? info.planName || '套餐' : '还没有套餐') : '—'
            }
            detail={
              info ? (hasPlan ? planText(info) : '购买套餐后即可连接') : ''
            }
            action={
              <Button onClick={() => navigate('/store')}>
                {hasPlan ? '续费' : '购买套餐'}
              </Button>
            }
          />
        </div>
        <Card
          label="订单、安全和更多"
          style={{ paddingTop: 6, paddingBottom: 6 }}
        >
          <ActionRow
            title="订单记录"
            description={
              orders?.some(isUnpaid)
                ? '有待支付的订单'
                : `最近 ${MAX_ORDERS} 笔购买和续费`
            }
          >
            <Button
              aria-expanded={showOrders}
              onClick={() => setShowOrders(!showOrders)}
            >
              {showOrders ? '收起' : '查看'}
            </Button>
          </ActionRow>
          {showOrders && (
            <div className="rh-fade">
              {orders?.length ? (
                orders
                  .slice(0, MAX_ORDERS)
                  .map((order) => (
                    <OrderRow key={order.tradeNo} order={order} />
                  ))
              ) : (
                <div
                  style={{ paddingBottom: 14, fontSize: 14, color: t.text2 }}
                >
                  {orders
                    ? '还没有订单'
                    : loading
                      ? '正在获取订单…'
                      : '暂时无法获取订单'}
                </div>
              )}
            </div>
          )}
          <ActionRow
            divider
            title="修改密码"
            description="修改后其他设备需要重新登录"
          >
            <Button disabled={working} onClick={() => setChanging(true)}>
              修改
            </Button>
          </ActionRow>
          <ActionRow
            divider
            title="重置订阅链接"
            description="怀疑订阅泄露时再用，旧的订阅链接和节点会立即失效"
          >
            <Button
              variant="danger"
              disabled={working}
              onClick={() => void confirmReset()}
            >
              重置
            </Button>
          </ActionRow>
          <ActionRow divider title="工单" description="遇到问题时联系客服">
            <Button onClick={openTickets}>打开</Button>
          </ActionRow>
        </Card>
      </div>
      <PasswordDialog open={changing} onClose={() => setChanging(false)} />
    </>
  )
}

export default AccountPage
