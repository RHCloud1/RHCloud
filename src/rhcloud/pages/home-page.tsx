import { useLockFn } from 'ahooks'
import dayjs from 'dayjs'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'

import { useTrafficData } from '@/hooks/use-traffic-data'
import { useTrafficGraphDataEnhanced } from '@/hooks/use-traffic-monitor'
import { useVisibility } from '@/hooks/use-visibility'
import { showNotice } from '@/services/notice-service'
import parseTraffic from '@/utils/parse-traffic'

import { loadAccount } from '../account-model'
import { NETWORK_ERROR, subscriptionMessage } from '../api'
import {
  Button,
  Card,
  LinkButton,
  PageHeader,
  Segmented,
  SwitchRow,
} from '../components/ui'
import { askConfirm } from '../confirm'
import {
  PROXY_MODES,
  useClashMode,
  useCloud,
  useConnection,
  useNodeGroups,
} from '../hooks'
import {
  enterNextMonth,
  fetchNextMonth,
  type NextMonth,
  runsLow,
} from '../next-month'
import { isIpv4Only, nodeDisplayName } from '../node-name'
import { storage } from '../storage'
import { loadStore } from '../store-model'
import { openPanel } from '../sync'
import {
  BRAND_BLUE,
  BRAND_GRADIENT,
  formatLatency,
  latencyColor,
  SIZE,
  useRhTokens,
} from '../theme'

const ModeSwitch = () => {
  const { mode, setMode } = useClashMode()
  return (
    <Segmented
      label="代理模式"
      options={PROXY_MODES}
      value={mode}
      onChange={setMode}
    />
  )
}

const ConnectionCard = () => {
  const t = useRhTokens()
  const navigate = useNavigate()
  const { connected, systemProxyOn, tunOn, setSystemProxy, setTun } =
    useConnection()
  const { current } = useNodeGroups()
  const { sync, syncing } = useCloud()

  const [busy, setBusy] = useState(false)
  // Counts connections made from this button; each one plays the ring once.
  const [rings, setRings] = useState(0)

  const toggle = useLockFn(async () => {
    setBusy(true)
    try {
      if (connected) {
        if (tunOn) await setTun(false)
        if (systemProxyOn) await setSystemProxy(false)
        return
      }
      // Without the RHCloud profile there is nothing to connect through yet.
      if (!storage.profileUid && !(await sync())) return
      await setSystemProxy(true)
      setRings((count) => count + 1)
    } finally {
      setBusy(false)
    }
  })

  const status =
    syncing && !connected
      ? '正在同步订阅…'
      : busy
        ? '请稍候…'
        : connected
          ? '已连接'
          : '未连接'

  return (
    <Card
      label="连接"
      style={{ display: 'flex', flexDirection: 'column', gap: SIZE.gap }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: SIZE.pad }}>
        <div style={{ position: 'relative', flexShrink: 0 }}>
          {(busy || (connected && rings > 0)) && (
            <span
              key={busy ? 'busy' : rings}
              aria-hidden="true"
              className={busy ? 'rh-halo-busy' : 'rh-halo'}
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: '50%',
                background: BRAND_BLUE,
                pointerEvents: 'none',
              }}
            />
          )}
          <button
            type="button"
            className="rh-connect"
            aria-label={connected ? '断开连接' : '连接'}
            aria-pressed={connected}
            aria-busy={busy}
            onClick={toggle}
            style={{
              width: 112,
              height: 112,
              position: 'relative',
              boxSizing: 'border-box',
              padding: 0,
              border: `2px solid ${connected ? 'transparent' : t.border}`,
              borderRadius: '50%',
              cursor: 'pointer',
              background: t.track,
              boxShadow: `0 10px 28px rgba(43,143,232,${connected ? 0.35 : 0})`,
              color: connected ? '#FFFFFF' : BRAND_BLUE,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {/* A gradient cannot fade by itself, so it is a layer of its own. */}
            <span
              aria-hidden="true"
              className="rh-connect-fill"
              style={{
                position: 'absolute',
                inset: -2,
                borderRadius: '50%',
                background: BRAND_GRADIENT,
                opacity: connected ? 1 : 0,
              }}
            />
            <svg
              width="44"
              height="44"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              aria-hidden="true"
              style={{ position: 'relative' }}
            >
              <path d="M12 3v8" />
              <path d="M6.3 6.8a8 8 0 1 0 11.4 0" />
            </svg>
          </button>
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            minWidth: 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13,
              fontWeight: 600,
              color: connected ? t.ok : t.text2,
            }}
          >
            <span
              className="rh-surface"
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: connected ? t.ok : t.inputBorder,
              }}
            />
            <span key={status} className="rh-fade">
              {status}
            </span>
          </div>
          <div
            key={current?.node ?? ''}
            className="rh-fade"
            style={{
              fontSize: 20,
              fontWeight: 700,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {current ? nodeDisplayName(current.node) : '还没有节点'}
          </div>
          {current && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13,
              }}
            >
              {current.selected !== current.node && (
                <span style={{ color: t.text2 }}>{current.selected}</span>
              )}
              {current.type && (
                <span
                  style={{
                    padding: '2px 8px',
                    borderRadius: 6,
                    background: t.chip,
                    color: t.link,
                    fontWeight: 600,
                  }}
                >
                  {current.type}
                  {isIpv4Only(current.node) && ' · 仅 IPv4'}
                </span>
              )}
              <span
                style={{
                  fontVariantNumeric: 'tabular-nums',
                  fontWeight: 600,
                  color: latencyColor(t, current.delay),
                }}
              >
                {formatLatency(current.delay)}
              </span>
            </div>
          )}
          <LinkButton
            onClick={() => navigate('/nodes')}
            style={{ alignSelf: 'flex-start' }}
          >
            切换节点 ›
          </LinkButton>
        </div>
      </div>
      <div
        style={{
          marginTop: 'auto',
          borderTop: `1px solid ${t.border}`,
          paddingTop: 4,
        }}
      >
        <SwitchRow
          title="系统代理"
          description="浏览器等大多数应用会自动走代理"
          checked={systemProxyOn}
          onChange={(value) => void setSystemProxy(value)}
        />
        <SwitchRow
          title="TUN 模式"
          description="接管全部应用的流量"
          checked={tunOn}
          onChange={(value) => void setTun(value)}
        />
      </div>
    </Card>
  )
}

const formatDay = (seconds: number) => dayjs.unix(seconds).format('YYYY-MM-DD')

/** Asks once more when there is still traffic to lose. */
const confirmNextMonth = async (next: NextMonth, trafficLeft: number) => {
  if (trafficLeft > 0) {
    const goOn = await askConfirm({
      title: '本月流量还没用完',
      message: `还剩 ${parseTraffic(trafficLeft).join(' ')}。提前进入下一个月后，剩下的流量会作废，不会加到下个月。`,
      confirmLabel: '仍要提前重置',
      danger: true,
    })
    if (!goOn) return false
  }
  return askConfirm({
    title: '进入下一个月',
    message: [
      `本月剩余的 ${next.dropDays} 天作废，流量立即重置。`,
      '以后每月的流量刷新日改为今天。',
      `到期时间：${formatDay(next.expiredAt)} → ${formatDay(next.newExpiredAt)}`,
    ].join('\n'),
    confirmLabel: '进入下一个月',
  })
}

const AccountCard = () => {
  const t = useRhTokens()
  const navigate = useNavigate()
  const { info, status, lastSyncAt, syncing, error, sync, refreshInfo } =
    useCloud()
  const email = storage.session?.email ?? ''

  useEffect(() => {
    const refresh = () => void refreshInfo()
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refreshInfo])

  const [nextMonth, setNextMonth] = useState<NextMonth | null>(null)
  const [entering, setEntering] = useState(false)
  const exhausted = status === 'trafficExhausted'
  const canOffer = (exhausted || status === 'active') && runsLow(info)
  useEffect(() => {
    if (!canOffer) return
    let current = true
    fetchNextMonth().then(
      (next) => {
        if (current) setNextMonth(next)
      },
      // Without an answer the last offer stays: the panel checks it again anyway.
      () => {},
    )
    return () => {
      current = false
    }
    // Every answer about the plan is a new `info`.
  }, [canOffer, info])
  const offer = canOffer ? nextMonth : null

  const used = info ? info.upload + info.download : 0
  const total = info?.transferEnable ?? 0

  const onNextMonth = useLockFn(async () => {
    if (!offer || !(await confirmNextMonth(offer, total - used))) return
    setEntering(true)
    try {
      await enterNextMonth(offer)
    } finally {
      setEntering(false)
    }
  })

  const percent =
    total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0
  const [usedNum, usedUnit] = parseTraffic(used)
  const [totalNum, totalUnit] = parseTraffic(total)
  const expiresAt = info?.expiredAt
    ? dayjs(
        info.expiredAt > 100000000000 ? info.expiredAt : info.expiredAt * 1000,
      )
    : null
  // Healthy subscriptions keep the renew button low-key; it only stands out when action is needed.
  const needsRenewal =
    info !== null &&
    (status !== 'active' ||
      percent >= 90 ||
      (expiresAt !== null && expiresAt.diff(dayjs(), 'day') < 7))

  const onSync = async () => {
    if (await sync()) showNotice.success('订阅已更新')
    loadStore.expire()
    loadAccount.expire()
  }

  return (
    <Card
      label="账户"
      style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            minWidth: 0,
          }}
        >
          <span style={{ fontSize: 13, color: t.text2 }}>当前账户</span>
          <span
            style={{
              fontSize: 15,
              fontWeight: 600,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {email}
          </span>
        </div>
        <LinkButton onClick={() => navigate('/account')}>用户中心 ›</LinkButton>
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
        }}
      >
        <span style={{ fontSize: 18, fontWeight: 700 }}>
          {info ? info.planName || '还没有套餐' : '正在获取套餐…'}
        </span>
        <span style={{ fontSize: 13, color: t.text2 }}>
          {expiresAt
            ? `${expiresAt.format('YYYY-MM-DD')} 到期`
            : info?.planName
              ? '长期有效'
              : ''}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div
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
              background: percent >= 90 ? t.bad : t.primary,
            }}
          />
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 13,
            color: t.text2,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span>
            已用 {usedNum} {usedUnit} /{' '}
            {total > 0 ? `${totalNum} ${totalUnit}` : '不限'}
          </span>
          <span>{total > 0 ? `${percent}%` : ''}</span>
        </div>
      </div>
      {status && status !== 'active' ? (
        <div
          role="alert"
          className="rh-fade"
          style={{ fontSize: 13, color: t.bad }}
        >
          {exhausted && offer
            ? '本月流量已用完，可以提前进入下一个月，马上重置流量'
            : subscriptionMessage(status)}
        </div>
      ) : (
        error && (
          <div
            role="alert"
            className="rh-fade"
            style={{ fontSize: 13, color: t.bad }}
          >
            同步失败：{error}
            {error !== NETWORK_ERROR && (
              <>
                {' 重试还不行，请到官网'}
                <LinkButton
                  onClick={() => void openPanel('ticket')}
                  style={{ fontSize: 13 }}
                >
                  提交工单
                </LinkButton>
              </>
            )}
          </div>
        )
      )}
      <div style={{ flexGrow: 1 }} />
      {/* What the user needs once the traffic is used up; until then a link further down will do. */}
      {offer && exhausted && (
        <Button
          variant="primary"
          className="rh-press rh-fade"
          loading={entering}
          onClick={onNextMonth}
        >
          进入下一个月 · 重置流量
        </Button>
      )}
      <div style={{ display: 'flex', gap: 12 }}>
        <Button loading={syncing} onClick={onSync} style={{ flex: 1 }}>
          同步订阅
        </Button>
        <Button
          variant={
            needsRenewal && !(exhausted && offer) ? 'primary' : 'secondary'
          }
          onClick={() => navigate('/store')}
          style={{ flex: 1 }}
        >
          {status === 'noPlan' ? '购买套餐' : '续费'}
        </Button>
      </div>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: '4px 12px',
          fontSize: 12,
          color: t.text2,
        }}
      >
        <span>
          {lastSyncAt
            ? `上次同步：${dayjs(lastSyncAt).fromNow()} · 每天自动更新`
            : '还没有同步过订阅'}
        </span>
        {offer && !exhausted && (
          <LinkButton onClick={onNextMonth} style={{ fontSize: 12 }}>
            {entering ? '正在重置…' : '进入下一个月 ›'}
          </LinkButton>
        )}
      </div>
    </Card>
  )
}

const GRAPH_W = 560
const GRAPH_H = 120

const TrafficCard = () => {
  const t = useRhTokens()
  const visible = useVisibility()
  const {
    response: { data: traffic },
  } = useTrafficData({ enabled: visible })
  const { dataPoints } = useTrafficGraphDataEnhanced()
  const [down, downUnit] = parseTraffic(traffic?.down ?? 0)
  const [up, upUnit] = parseTraffic(traffic?.up ?? 0)

  const paths = useMemo(() => {
    const points = dataPoints.slice(-60)
    if (points.length < 2) return null
    const max = Math.max(1024, ...points.map((p) => Math.max(p.up, p.down)))
    const line = (key: 'up' | 'down') =>
      points
        .map((p, i) => {
          const x = (i / (points.length - 1)) * GRAPH_W
          const y = GRAPH_H - 6 - (p[key] / max) * (GRAPH_H - 16)
          return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
        })
        .join(' ')
    const down = line('down')
    return {
      down,
      up: line('up'),
      area: `${down} L${GRAPH_W} ${GRAPH_H} L0 ${GRAPH_H} Z`,
    }
  }, [dataPoints])

  return (
    <Card
      label="实时流量"
      style={{
        display: 'flex',
        gap: SIZE.pad,
        alignItems: 'stretch',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 14,
          width: 170,
          flexShrink: 0,
        }}
      >
        <div style={{ fontSize: 15, fontWeight: 600 }}>实时流量</div>
        <div>
          <div style={{ fontSize: 12, color: t.text2 }}>下载</div>
          <div
            style={{
              fontSize: 22,
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              color: t.link,
            }}
          >
            {down}{' '}
            <span style={{ fontSize: 13, fontWeight: 500 }}>{downUnit}/s</span>
          </div>
        </div>
        <div>
          <div style={{ fontSize: 12, color: t.text2 }}>上传</div>
          <div
            style={{
              fontSize: 22,
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              color: t.up,
            }}
          >
            {up}{' '}
            <span style={{ fontSize: 13, fontWeight: 500 }}>{upUnit}/s</span>
          </div>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="最近的上传和下载速度曲线"
        style={{ flex: 1, minWidth: 0, height: 140 }}
      >
        {paths && (
          <>
            <path d={paths.area} fill={t.areaFill} />
            <path
              d={paths.down}
              fill="none"
              stroke={BRAND_BLUE}
              strokeWidth="2.5"
            />
            <path
              d={paths.up}
              fill="none"
              stroke={t.up}
              strokeWidth="2"
              strokeDasharray="5 4"
            />
          </>
        )}
      </svg>
    </Card>
  )
}

const HomePage = () => (
  <>
    <PageHeader title="首页" actions={<ModeSwitch />} />
    <div style={{ display: 'flex', flexDirection: 'column', gap: SIZE.gap }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: SIZE.gap,
        }}
      >
        <ConnectionCard />
        <AccountCard />
      </div>
      <TrafficCard />
    </div>
  </>
)

export default HomePage
