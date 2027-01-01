import { convertFileSrc } from '@tauri-apps/api/core'
import { useState } from 'react'

import { SIZE, useRhTokens } from '../theme'

import { LinkButton } from './ui'

/**
 * A video that plays in place. The app fetches it (src-tauri/src/rhcloud/video.rs), so the webview
 * never connects to the site it comes from. Nothing is loaded before it is opened.
 */
export const VideoGuide = ({
  title,
  name,
}: {
  title: string
  name: string
}) => {
  const t = useRhTokens()
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const toggle = () => {
    setFailed(false)
    setOpen(!open)
  }
  return (
    <div
      style={{
        flexShrink: 0,
        borderRadius: SIZE.radius,
        border: `1px solid ${t.border}`,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 12,
          padding: '8px 14px',
        }}
      >
        <span style={{ fontWeight: 600 }}>{title}</span>
        <LinkButton onClick={toggle}>{open ? '收起' : '看视频'}</LinkButton>
      </div>
      {open && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            aspectRatio: '16 / 9',
            background: '#000000',
            color: '#FFFFFF',
          }}
        >
          {failed ? (
            <div>
              视频加载失败，
              <LinkButton onClick={() => setFailed(false)}>重试</LinkButton>
            </div>
          ) : (
            <video
              src={convertFileSrc(name, 'rhvideo')}
              controls
              autoPlay
              controlsList="nodownload noremoteplayback"
              disablePictureInPicture
              onError={() => setFailed(true)}
              style={{ width: '100%', height: '100%' }}
            />
          )}
        </div>
      )}
    </div>
  )
}
