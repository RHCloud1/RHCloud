import { type ReactNode, useState } from 'react'

import { askConfirm } from '../confirm'
import { openGiftCard } from '../gift-model'
import { useLast } from '../hooks'
import { isUnpaid, methodFee, money } from '../store'
import {
  applyCoupon,
  type Catalog,
  chooseMethod,
  closeCheckout,
  type Draft,
  draftMethodId,
  draftQuote,
  orderDraft,
  spendableBalance,
  storeState,
  waitForGiftCard,
} from '../store-model'
import { useRhTokens } from '../theme'

import { Field } from './field'
import { Modal } from './modal'
import { Button, LinkButton, RadioList } from './ui'

/** Asks about the current plan, then about an unpaid order, then goes on. */
const submit = async (withGiftCard: boolean) => {
  const { draft, catalog } = storeState.get()
  if (!draft || !catalog) return
  const { orders } = catalog
  if (
    draft.warning &&
    !(await askConfirm({
      title: '请确认',
      message: draft.warning,
      confirmLabel: '继续',
    }))
  )
    return
  if (!orders.every(isUnpaid)) {
    await askConfirm({
      title: '请稍候',
      message: '上一笔订单正在开通，请稍候再下单。',
      confirmLabel: '知道了',
      cancelLabel: null,
    })
    return
  }
  if (
    orders.length > 0 &&
    !(await askConfirm({
      title: '有未支付的订单',
      message:
        '下单前需要先取消它，已抵扣的余额会退回并用于这次购买。如果那笔订单已经付款，请不要取消。',
      confirmLabel: '取消旧订单并继续',
    }))
  )
    return
  const now = storeState.get()
  if (!now.draft || !now.catalog) return
  const due = draftQuote(now.draft, now.catalog)?.due ?? 0
  if (due <= 0 || !withGiftCard) {
    orderDraft(orders)
    return
  }
  waitForGiftCard(orders)
  openGiftCard(due, true)
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
    <span>{label}</span>
    <span style={{ fontVariantNumeric: 'tabular-nums' }}>{children}</span>
  </div>
)

const CouponInput = ({ disabled }: { disabled: boolean }) => {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const { checkingCoupon } = storeState.useValue()
  if (!open)
    return (
      <LinkButton
        onClick={() => setOpen(true)}
        style={{ alignSelf: 'flex-start' }}
      >
        使用优惠码
      </LinkButton>
    )
  const apply = () => void applyCoupon(code.trim())
  return (
    <Field
      label="优惠码"
      value={code}
      autoFocus
      onChange={(event) => setCode(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') apply()
      }}
      trailing={
        <Button
          loading={checkingCoupon}
          disabled={disabled}
          onClick={apply}
          style={{ height: 44 }}
        >
          使用
        </Button>
      }
    />
  )
}

const Details = ({
  draft,
  catalog,
  working,
}: {
  draft: Draft
  catalog: Catalog
  working: boolean
}) => {
  const t = useRhTokens()
  const quote = draftQuote(draft, catalog)
  if (!quote) return null
  const methods = quote.due > 0 ? (catalog.methods ?? []) : []
  const deductions = [
    { label: `优惠（${draft.coupon?.name ?? ''}）`, value: quote.couponOff },
    { label: '会员折扣', value: quote.discountOff },
    { label: '旧套餐折抵', value: quote.creditUsed },
    { label: '余额抵扣', value: quote.balanceUsed },
  ].filter(({ value }) => value > 0)
  const note =
    quote.due <= 0
      ? `确认后立即开通，节点会自动更新。${
          quote.creditLeft > 0
            ? `\n折抵还剩 ${money(quote.creditLeft)}，开通后转入账户余额。`
            : ''
        }`
      : methods.length > 0
        ? '下一步在浏览器打开支付页面，付款后会自动开通。'
        : `余额还差 ${money(quote.due)}。下一步买一张对应面额的礼品卡，到账后自动充进余额并开通。面额大的，多出来的留在余额里。`
  return (
    <>
      <div style={{ color: t.text2 }}>
        账户余额 {money(spendableBalance(catalog))}
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          padding: '14px 16px',
          borderRadius: 10,
          background: t.bg,
        }}
      >
        <Row label={`${draft.plan.name} × ${draft.period.label}`}>
          {money(quote.price)}
        </Row>
        {deductions.map(({ label, value }) => (
          <Row key={label} label={label}>
            -{money(value)}
          </Row>
        ))}
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            paddingTop: 8,
            borderTop: `1px solid ${t.border}`,
            fontWeight: 600,
          }}
        >
          <span>还需支付</span>
          <span
            key={quote.due}
            className="rh-fade"
            style={{
              fontSize: 22,
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              color: t.link,
            }}
          >
            {money(quote.due)}
          </span>
        </div>
      </div>
      <CouponInput key={draft.plan.id} disabled={working} />
      {methods.length > 0 && (
        <RadioList
          label="选择支付方式"
          options={methods.map((method) => {
            const fee = methodFee(method, quote.due)
            return {
              value: method.id,
              label:
                fee > 0
                  ? `${method.name}（手续费 ${money(fee)}）`
                  : method.name,
            }
          })}
          value={draftMethodId(draft, catalog)}
          disabled={working}
          onChange={chooseMethod}
        />
      )}
      <div style={{ fontSize: 13, color: t.text2, whiteSpace: 'pre-line' }}>
        {note}
      </div>
    </>
  )
}

/** Confirms one purchase: price, coupon, credit for the old plan and balance. What the balance lacks is paid with a gift card. */
export const CheckoutDialog = () => {
  const { draft, catalog, stage, checkingCoupon } = storeState.useValue()
  const shown = useLast(draft)
  const working = stage.type === 'working' ? stage.text : ''
  const due = shown && catalog ? (draftQuote(shown, catalog)?.due ?? 0) : 0
  const online = due > 0 && Boolean(catalog?.methods?.length)
  const ready = Boolean(draft?.ready) && !checkingCoupon && !working
  return (
    <Modal
      open={draft !== null && catalog !== null}
      title={shown ? `${shown.plan.name} · ${shown.period.label}` : ''}
      onClose={closeCheckout}
      locked={Boolean(working)}
      footer={
        <>
          {online && (
            <Button disabled={!ready} onClick={() => void submit(true)}>
              买礼品卡并开通
            </Button>
          )}
          <Button
            variant="primary"
            disabled={!ready}
            loading={Boolean(working) || (draft !== null && !draft.ready)}
            onClick={() => void submit(!online)}
          >
            {working ||
              (online ? '去支付' : due > 0 ? '买礼品卡并开通' : '确认开通')}
          </Button>
        </>
      }
    >
      {shown && catalog && (
        <Details draft={shown} catalog={catalog} working={Boolean(working)} />
      )}
    </Modal>
  )
}
