import parseTraffic from '@/utils/parse-traffic'
import { version as currentVersion } from '@root/package.json'

import { useLast } from '../hooks'
import { openPanel } from '../sync'
import { useRhTokens } from '../theme'
import {
  cancelUpdate,
  closeUpdate,
  installUpdate,
  updateState,
} from '../update'

import { Modal } from './modal'
import { Button, LinkButton } from './ui'

/** Offers the new version, then shows how far the download is. */
export const UpdateDialog = () => {
  const t = useRhTokens()
  const { update, open, phase, percent } = updateState.useValue()
  const shown = useLast(update)
  const busy = phase === 'downloading' || phase === 'installing'
  return (
    <Modal
      open={open && update !== null}
      title={`新版本 ${shown?.version ?? ''}`}
      onClose={closeUpdate}
      locked={busy}
      width={420}
      footer={
        phase === 'installing' ? undefined : phase === 'downloading' ? (
          <Button onClick={cancelUpdate}>取消</Button>
        ) : (
          <>
            <Button onClick={closeUpdate}>以后再说</Button>
            <Button variant="primary" onClick={installUpdate}>
              {phase === 'failed' ? '重试' : '立即更新'}
            </Button>
          </>
        )
      }
    >
      {shown?.notes && (
        <div style={{ whiteSpace: 'pre-line' }}>{shown.notes}</div>
      )}
      {busy ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div
            role="progressbar"
            aria-label="下载进度"
            aria-valuenow={percent}
            style={{
              height: 8,
              borderRadius: 4,
              background: t.track,
              overflow: 'hidden',
            }}
          >
            <div
              className="rh-bar"
              style={{
                width: `${percent}%`,
                height: '100%',
                borderRadius: 4,
                background: t.primary,
              }}
            />
          </div>
          <div style={{ fontSize: 13, color: t.text2 }}>
            {phase === 'installing'
              ? '下载完成，正在安装。RHCloud 会自动关闭，装好后重新打开。'
              : `正在下载 ${percent}%`}
          </div>
        </div>
      ) : phase === 'failed' ? (
        <div role="alert" style={{ fontSize: 13, color: t.bad }}>
          更新没有完成。重试还不行，请到
          <LinkButton
            onClick={() => void openPanel('dashboard')}
            style={{ fontSize: 13 }}
          >
            官网
          </LinkButton>
          下载安装包。
        </div>
      ) : (
        <div style={{ fontSize: 13, color: t.text2 }}>
          当前版本 {currentVersion}
          {shown && shown.size > 0
            ? `，下载 ${parseTraffic(shown.size).join(' ')}`
            : ''}
          。更新时连接会断开一小会儿。
        </div>
      )}
    </Modal>
  )
}
