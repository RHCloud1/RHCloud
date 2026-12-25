import { CircularProgress } from '@mui/material'
import { type ReactNode, useState } from 'react'

import { openExternalUrl } from '@/utils/open-external-url'

import { Modal } from '../components/modal'
import {
  Button,
  Card,
  LinkButton,
  PageHeader,
  RadioList,
  Segmented,
} from '../components/ui'
import { askConfirm } from '../confirm'
import { openGiftCard } from '../gift-model'
import { useReloadOnReturn } from '../hooks'
import {
  type Account,
  type Feature,
  hasActivePlan,
  isGiftShopUrl,
  isUnpaid,
  money,
  type Order,
  type Period,
  PERIODS,
  type Plan,
  savedPercent,
} from '../store'
import {
  cancelUnpaidOrder,
  loadStore,
  resumeOrder,
  selectPlan,
  storeState,
} from '../store-model'
import { openPanel } from '../sync'
import { SIZE, useRhTokens } from '../theme'

/** The gift card shop is built into the app, any other link opens in the browser. */
const openLink = (url: string) => {
  if (isGiftShopUrl(url)) openGiftCard()
  else void openExternalUrl(url)
}

const FeatureText = ({ text, links }: Feature) => {
  const parts: ReactNode[] = []
  let from = 0
  for (const { start, end, url } of links) {
    parts.push(
      text.slice(from, start),
      <LinkButton key={start} onClick={() => openLink(url)}>
        {text.slice(start, end)}
      </LinkButton>,
    )
    from = end
  }
  return (
    <span>
      {parts}
      {text.slice(from)}
    </span>
  )
}

const featuresOf = (plan: Plan): Feature[] =>
  plan.features.length > 0
    ? plan.features
    : [
        `${plan.trafficGb} GB 流量`,
        plan.speedLimit > 0 ? `最高 ${plan.speedLimit} Mbps` : '',
        plan.deviceLimit > 0 ? `最多 ${plan.deviceLimit} 台设备同时在线` : '',
      ]
        .filter(Boolean)
        .map((text) => ({ text, links: [] }))

const PlanCard = ({
  plan,
  period,
  account,
}: {
  plan: Plan
  period: Period
  account: Account
}) => {
  const t = useRhTokens()
  const price = plan.prices[period.key] ?? 0
  const current = plan.id === account.planId
  const buyable = current ? plan.renewable : !plan.soldOut
  const saved = savedPercent(plan, period)
  const action = buyable
    ? current
      ? '续费'
      : hasActivePlan(account)
        ? '更换为此套餐'
        : '购买'
    : current
      ? '暂不支持续费'
      : '已售罄'
  return (
    <Card
      label={plan.name}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        borderColor: current ? t.primary : t.border,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          minHeight: 26,
        }}
      >
        <span style={{ fontSize: 17, fontWeight: 700 }}>{plan.name}</span>
        {current && (
          <span
            style={{
              padding: '2px 10px',
              borderRadius: 6,
              background: t.chip,
              color: t.link,
              fontSize: 13,
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }}
          >
            当前套餐
          </span>
        )}
      </div>
      <div>
        {/* Another period: the new price fades in, the card stays. */}
        <div key={period.key} className="rh-fade">
          <span
            style={{
              fontSize: 30,
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {money(price)}
          </span>{' '}
          <span style={{ fontSize: 14, color: t.text2 }}>{period.unit}</span>
          {period.months > 1 && (
            <div style={{ fontSize: 13, color: t.text2 }}>
              约 {money(Math.floor(price / period.months))} / 月
              {saved > 0 && (
                <span style={{ color: t.ok, fontWeight: 600 }}>
                  {' '}
                  · 省 {saved}%
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      <ul
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          flexGrow: 1,
          margin: 0,
          padding: 0,
          listStyle: 'none',
          fontSize: 14,
          lineHeight: 1.5,
        }}
      >
        {featuresOf(plan).map((feature) => (
          <li key={feature.text} style={{ display: 'flex', gap: 10 }}>
            <span aria-hidden="true" style={{ color: t.ok, fontWeight: 700 }}>
              ✓
            </span>
            <FeatureText {...feature} />
          </li>
        ))}
      </ul>
      <Button
        variant="primary"
        disabled={!buyable}
        onClick={() => void selectPlan(plan, period)}
      >
        {action}
      </Button>
    </Card>
  )
}

const cancel = async (order: Order) => {
  const confirmed = await askConfirm({
    title: '取消订单',
    message:
      '取消后，已抵扣的余额会退回账户。如果已经付款，请不要取消，稍等片刻会自动开通。',
    confirmLabel: '取消订单',
    danger: true,
  })
  if (confirmed) cancelUnpaidOrder(order)
}

/** The unfinished order, which has to be paid or cancelled before the next one. */
const OrderCard = ({ order }: { order: Order }) => {
  const t = useRhTokens()
  const { catalog, stage } = storeState.useValue()
  const [methodId, setMethodId] = useState<number | null>(null)
  const [picking, setPicking] = useState(false)
  const unpaid = isUnpaid(order)
  const methods = catalog?.methods ?? []
  const working = stage.type === 'working'
  const chosen = methodId ?? methods.at(0)?.id ?? null

  const pay = () => {
    if (order.due <= 0) resumeOrder(order, null)
    else if (methods.length === 0)
      void askConfirm({
        title: '不能在线支付',
        message:
          '目前没有在线支付方式。请取消这笔订单，重新选套餐，用礼品卡付款。',
        confirmLabel: '知道了',
        cancelLabel: null,
      })
    else if (methods.length === 1) resumeOrder(order, methods[0].id)
    else setPicking(true)
  }

  return (
    <Card
      label="未完成的订单"
      style={{ display: 'flex', alignItems: 'center', gap: SIZE.gap }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>
          {unpaid ? '有未支付的订单' : '正在开通'}
        </div>
        <div style={{ fontSize: 13, color: t.text2 }}>
          {[
            order.planName,
            order.period?.label,
            unpaid && order.due > 0 ? `还需支付 ${money(order.due)}` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
      {working && <span style={{ color: t.text2 }}>{stage.text}</span>}
      {unpaid && (
        <>
          <Button disabled={working} onClick={() => void cancel(order)}>
            取消订单
          </Button>
          <Button variant="primary" disabled={working} onClick={pay}>
            {order.due > 0 ? '继续支付' : '确认开通'}
          </Button>
        </>
      )}
      <Modal
        open={picking}
        title="选择支付方式"
        onClose={() => setPicking(false)}
        width={400}
        footer={
          <Button
            variant="primary"
            onClick={() => {
              setPicking(false)
              resumeOrder(order, chosen)
            }}
          >
            去支付
          </Button>
        }
      >
        <RadioList
          label="支付方式"
          options={methods.map(({ id, name }) => ({ value: id, label: name }))}
          value={chosen}
          onChange={setMethodId}
        />
      </Modal>
    </Card>
  )
}

const StorePage = () => {
  const t = useRhTokens()
  const { catalog, loading, loadError } = storeState.useValue()
  const [periodKey, setPeriodKey] = useState('')
  useReloadOnReturn(loadStore)

  const plans = catalog?.plans ?? []
  const periods = PERIODS.filter(({ key }) =>
    plans.some((plan) => plan.prices[key] !== undefined),
  )
  const period =
    periods.find(({ key }) => key === periodKey) ?? periods.at(0) ?? null
  const order = catalog?.orders.at(0)
  const message = catalog
    ? plans.length === 0
      ? '暂时没有可购买的套餐'
      : ''
    : loadError

  return (
    <>
      <PageHeader
        title="套餐"
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            {/* With plans on screen they are refreshed silently. */}
            {loading && plans.length === 0 && <CircularProgress size={18} />}
            {periods.length > 1 && period && (
              <Segmented
                label="付款周期"
                options={periods.map(({ key, label }) => ({
                  value: key,
                  label,
                }))}
                value={period.key}
                onChange={setPeriodKey}
              />
            )}
            <LinkButton onClick={() => void openPanel('plan')}>
              网页购买 ›
            </LinkButton>
          </div>
        }
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: SIZE.gap }}>
        {order && <OrderCard key={order.tradeNo} order={order} />}
        {message && !loading && (
          <Card
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 14,
              padding: '40px 20px',
              color: t.text2,
            }}
          >
            <div role="alert">{message}</div>
            <Button onClick={() => void loadStore()}>重试</Button>
          </Card>
        )}
        {!catalog && loading && (
          <div style={{ fontSize: 14, color: t.text2 }}>正在获取套餐…</div>
        )}
        {catalog && period && (
          <div
            className="rh-fade"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
              gap: SIZE.gap,
            }}
          >
            {plans
              .filter((plan) => plan.prices[period.key] !== undefined)
              .map((plan) => (
                <PlanCard
                  key={plan.id}
                  plan={plan}
                  period={period}
                  account={catalog.account}
                />
              ))}
          </div>
        )}
      </div>
    </>
  )
}

export default StorePage
