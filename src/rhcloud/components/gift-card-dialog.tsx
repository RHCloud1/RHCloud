import { CircularProgress } from '@mui/material'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { QRCodeSVG } from 'qrcode.react'
import { type CSSProperties, type ReactNode, useEffect, useState } from 'react'

import { showNotice } from '@/services/notice-service'
import { openExternalUrl } from '@/utils/open-external-url'

import { askConfirm } from '../confirm'
import {
  chooseGiftMethod,
  chooseProduct,
  closeGiftCard,
  discardGiftOrder,
  finishCodes,
  giftState,
  type GiftStep,
  loadGiftCards,
  orderGiftCard,
  redeemAgain,
} from '../gift-model'
import {
  faceValue,
  GIFT_ABNORMAL,
  GIFT_PENDING,
  type GiftProduct,
  isBuyable,
} from '../gift-shop'
import { SHOP_BASE_URL } from '../request'
import { money } from '../store'
import { useRhTokens } from '../theme'

import { ExchangeCard } from './exchange-card'
import { Modal } from './modal'
import { Button, LinkButton, RadioList } from './ui'
import { VideoGuide } from './video-guide'

const copy = (text: string) =>
  writeText(text).then(
    () => showNotice.success('已复制', 2000),
    (error) => showNotice.error(error),
  )

const Note = ({
  children,
  style,
}: {
  children: ReactNode
  style?: CSSProperties
}) => {
  const t = useRhTokens()
  return (
    <div
      style={{ fontSize: 13, color: t.text2, whiteSpace: 'pre-line', ...style }}
    >
      {children}
    </div>
  )
}

const productLabel = (product: GiftProduct) => {
  if (!product.inStock) return `${product.name} · 已售罄`
  return product.methods.length === 0
    ? `${product.name} · ${product.price}（暂无可用的付款方式）`
    : `${product.name} · ${product.price}`
}

const Pick = ({
  step,
  need,
  forPurchase,
}: {
  step: Extract<GiftStep, { type: 'pick' }>
  need: number
  forPurchase: boolean
}) => {
  const { products, product, method, ordering } = step
  if (products.length === 0) return <div>暂时没有可购买的礼品卡。</div>
  const missing = need - ((product && faceValue(product)) ?? need)
  return (
    <>
      {need > 0 && (
        <div>
          {missing > 0
            ? `还差 ${money(need)}，这张不够，充进去后还差 ${money(missing)}。`
            : `还差 ${money(need)}，请选对应面额的礼品卡（已帮你选好）。面额大的，多出来的留在余额里。`}
        </div>
      )}
      <RadioList
        label="礼品卡"
        options={products.map((item) => ({
          value: item.id,
          label: productLabel(item),
          disabled: !isBuyable(item),
        }))}
        value={product?.id ?? null}
        disabled={ordering}
        onChange={(id) => {
          const chosen = products.find((item) => item.id === id)
          if (chosen) chooseProduct(chosen)
        }}
      />
      {product && product.methods.length > 0 && (
        <>
          <div style={{ fontWeight: 600 }}>付款方式</div>
          <RadioList
            label="付款方式"
            options={product.methods.map((item) => ({
              value: item.code,
              label: item.name,
            }))}
            value={method?.code ?? null}
            disabled={ordering}
            onChange={(code) => {
              const chosen = product.methods.find((item) => item.code === code)
              if (chosen) chooseGiftMethod(chosen)
            }}
          />
        </>
      )}
      <Note>
        {forPurchase
          ? '付款到账后会自动充进余额，并开通刚才选的套餐，不用复制卡密。中途关掉客户端也不会丢，重新打开后会充进余额，再点一次开通就行。'
          : '选一张礼品卡付款，到账后自动充进余额，不用复制卡密。'}
      </Note>
    </>
  )
}

const Countdown = ({ deadline }: { deadline: number }) => {
  const t = useRhTokens()
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const left = Math.floor((deadline - now) / 1000)
  if (left <= 0) return null
  return (
    <div
      style={{
        fontWeight: 600,
        fontVariantNumeric: 'tabular-nums',
        color: t.warn,
      }}
    >
      请在 {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} 内付款
    </div>
  )
}

const CopyRow = ({ label, text }: { label: string; text: string }) => {
  const t = useRhTokens()
  return (
    <div>
      <div style={{ fontSize: 13, color: t.text2 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 15,
            fontWeight: 600,
            fontVariantNumeric: 'tabular-nums',
            overflowWrap: 'anywhere',
            userSelect: 'text',
          }}
        >
          {text}
        </span>
        <LinkButton onClick={() => void copy(text)}>复制</LinkButton>
      </div>
    </div>
  )
}

const statusText = ({
  order,
  error,
}: Extract<GiftStep, { type: 'waiting' }>) => {
  if (error) return `暂时查不到订单状态，会自动重试。${error}`
  if (!order) return '正在查询订单…'
  if (order.status === GIFT_PENDING)
    return '正在等待到账，到账后自动兑换。可以先去付款再回来，关掉这个窗口也会继续等。'
  if (order.status === GIFT_ABNORMAL)
    return '已收到付款，但没能自动发卡。请不要重新付款，把下面的订单号发给客服处理。'
  return '订单已过期。如果已经付款，请不要重新下单，稍后会继续识别；一直没到账请联系客服。'
}

const discard = async () => {
  const unpaid = await askConfirm({
    title: '确定没有付款吗？',
    message:
      '客户端将不再跟踪这笔订单，没付款的订单会自动过期。如果已经付款，请返回等待到账。',
    confirmLabel: '没有付款，重新选择',
  })
  if (unpaid) discardGiftOrder()
}

const Waiting = ({
  step,
}: {
  step: Extract<GiftStep, { type: 'waiting' }>
}) => {
  const t = useRhTokens()
  const { order, saved, deadline } = step
  const pay = order?.pay
  return (
    <>
      {order?.productName && (
        <div style={{ fontSize: 16, fontWeight: 600 }}>{order.productName}</div>
      )}
      {pay?.type === 'usdt' && (
        <div style={{ display: 'flex', gap: 18, alignItems: 'flex-start' }}>
          <div
            style={{
              flexShrink: 0,
              padding: 10,
              borderRadius: 10,
              border: `1px solid ${t.border}`,
              background: '#FFFFFF',
              lineHeight: 0,
            }}
          >
            <QRCodeSVG value={pay.address} size={132} level="M" />
          </div>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              minWidth: 0,
              flex: 1,
            }}
          >
            <CopyRow label="转账金额（必须一分不差）" text={pay.amount} />
            <CopyRow label="收款地址" text={pay.address} />
          </div>
        </div>
      )}
      {pay?.type === 'usdt' && (
        <div style={{ color: t.bad, fontWeight: 600 }}>
          只能用 {pay.networkName} 转 USDT，用错网络钱会丢失
        </div>
      )}
      {pay?.type === 'page' && (
        <Button
          variant="primary"
          onClick={() => void openExternalUrl(pay.url)}
          style={{ alignSelf: 'flex-start' }}
        >
          打开支付页面
        </Button>
      )}
      {order?.status === GIFT_PENDING && <Countdown deadline={deadline} />}
      <div key={statusText(step)} className="rh-fade">
        {statusText(step)}
      </div>
      <Note>
        订单号 {saved.orderNo} · 取卡密码 {saved.password}{' '}
        <LinkButton
          onClick={() => void copy(`${saved.orderNo} ${saved.password}`)}
          style={{ fontSize: 13 }}
        >
          复制
        </LinkButton>
        {'\n'}万一需要，可以凭它们在发卡站网页查单
      </Note>
    </>
  )
}

/** Tops up the balance with a gift card, which is redeemed by itself once it is paid. */
export const GiftCardDialog = () => {
  const { open, need, forPurchase, step } = giftState.useValue()
  const ordering = step.type === 'pick' && step.ordering
  const web = (
    <Button onClick={() => void openExternalUrl(SHOP_BASE_URL)}>
      网页购买
    </Button>
  )

  const footer = () => {
    switch (step.type) {
      case 'pick':
        return (
          <>
            {!ordering && web}
            {step.products.length > 0 && (
              <Button
                variant="primary"
                loading={ordering}
                disabled={!step.product || !step.method}
                onClick={() => void orderGiftCard()}
              >
                {ordering ? '正在下单…' : '下单'}
              </Button>
            )}
          </>
        )
      case 'failed':
        return (
          <>
            {web}
            <Button variant="primary" onClick={() => void loadGiftCards()}>
              重试
            </Button>
          </>
        )
      case 'waiting':
        return (
          <Button onClick={() => void discard()}>没有付款，重新选择</Button>
        )
      case 'done':
        return (
          <Button variant="primary" onClick={closeGiftCard}>
            完成
          </Button>
        )
      case 'codes':
        return (
          <>
            <Button onClick={finishCodes}>我已保存，关闭</Button>
            <Button onClick={() => void copy(step.codes.join('\n'))}>
              复制卡密
            </Button>
            <Button variant="primary" onClick={redeemAgain}>
              重新兑换
            </Button>
          </>
        )
      default:
        return null
    }
  }

  return (
    <Modal
      open={open}
      title={forPurchase ? '购买礼品卡' : '充值余额'}
      onClose={closeGiftCard}
      locked={ordering || step.type === 'redeeming'}
      width={500}
      footer={footer()}
    >
      {(step.type === 'loading' || step.type === 'redeeming') && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            minHeight: 120,
          }}
        >
          <CircularProgress size={20} />
          {step.type === 'redeeming' ? '已到账，正在兑换…' : '正在连接发卡站…'}
        </div>
      )}
      {/* One for both steps, so that it plays on when the order is placed. */}
      {(step.type === 'pick' || step.type === 'waiting') && (
        <>
          <VideoGuide title="如何购买 USDT" name="guide-usdt" />
          <ExchangeCard />
        </>
      )}
      {step.type === 'pick' && (
        <Pick step={step} need={need} forPurchase={forPurchase} />
      )}
      {step.type === 'waiting' && <Waiting step={step} />}
      {(step.type === 'failed' || step.type === 'done') && (
        <div style={{ whiteSpace: 'pre-line' }}>{step.message}</div>
      )}
      {step.type === 'codes' && (
        <div style={{ whiteSpace: 'pre-line', userSelect: 'text' }}>
          {`已付款，但自动兑换没有成功：\n${step.message}\n\n如果余额已经增加，说明已经兑换过了。也可以复制卡密，到官网用户中心兑换：\n${step.codes.join('\n')}`}
        </div>
      )}
    </Modal>
  )
}
