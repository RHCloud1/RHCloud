import { confirmState, settleConfirm } from '../confirm'
import { useLast } from '../hooks'

import { Modal } from './modal'
import { Button } from './ui'

/** Shows whatever askConfirm() asks. */
export const ConfirmDialog = () => {
  const { question } = confirmState.useValue()
  const shown = useLast(question)
  const back = () => settleConfirm(false)
  return (
    <Modal
      open={question !== null}
      title={shown?.title ?? ''}
      onClose={back}
      width={420}
      footer={
        <>
          {shown?.cancelLabel !== null && (
            <Button onClick={back}>{shown?.cancelLabel ?? '返回'}</Button>
          )}
          <Button
            variant={shown?.danger ? 'danger' : 'primary'}
            onClick={() => settleConfirm(true)}
          >
            {shown?.confirmLabel}
          </Button>
        </>
      }
    >
      <div style={{ whiteSpace: 'pre-line' }}>{shown?.message}</div>
    </Modal>
  )
}
