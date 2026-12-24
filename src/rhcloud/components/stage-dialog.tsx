import { QRCodeSVG } from 'qrcode.react'

import { useLast } from '../hooks'
import { finishStage, type Stage, storeState } from '../store-model'

import { Modal } from './modal'
import { Button } from './ui'

type Outcome = Exclude<Stage, { type: 'idle' } | { type: 'working' }>

const TITLES: Record<Outcome['type'], string> = {
  qr: '扫码支付',
  done: '已开通',
  late: '正在开通',
  failed: '没有完成',
}

const messageOf = (outcome: Outcome) => {
  if (outcome.type === 'qr') return '付款后会自动开通，这个窗口可以关闭。'
  if (outcome.type === 'done') return '套餐已生效，节点正在自动更新。'
  if (outcome.type === 'late')
    return '订单已提交，开通比平时慢一些。开通后会自动更新节点。'
  return outcome.message
}

/** What became of an order, on whatever page the user is by then. */
export const StageDialog = () => {
  const { stage } = storeState.useValue()
  const outcome =
    stage.type === 'idle' || stage.type === 'working' ? null : stage
  const shown = useLast<Outcome>(outcome)
  return (
    <Modal
      open={outcome !== null}
      title={shown ? TITLES[shown.type] : ''}
      onClose={finishStage}
      width={400}
      footer={
        <Button variant="primary" onClick={finishStage}>
          {shown?.type === 'qr' ? '关闭' : '知道了'}
        </Button>
      }
    >
      {shown?.type === 'qr' && (
        <div
          style={{
            alignSelf: 'center',
            padding: 14,
            borderRadius: 10,
            background: '#FFFFFF',
            lineHeight: 0,
          }}
        >
          <QRCodeSVG value={shown.content} size={220} level="M" />
        </div>
      )}
      <div style={{ whiteSpace: 'pre-line' }}>{shown && messageOf(shown)}</div>
    </Modal>
  )
}
