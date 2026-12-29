import { showNotice } from '@/services/notice-service'

import { subscriptionStatus, type SubscriptionInfo } from './api'
import { cloudState, notifyError, refreshInfo, resync } from './cloud-state'
import { requireObject, toInt } from './json'
import { askActiveDomain, postToPanel, UnconfirmedError } from './request'
import { markOutdated } from './state'
import { withFreshToken } from './sync'

/*
 * The MonthCycle panel plugin: a subscription with whole months left can move into its next month
 * now. The rest of this month is dropped and the traffic starts again.
 */

export interface NextMonth {
  /** Days of this month that are dropped. */
  dropDays: number
  /** Unix seconds, as the other two. */
  expiredAt: number
  newExpiredAt: number
  /** Sent back, so that the panel never drops a second month for the same request. */
  cycleEnd: number
}

/** Only offered once more than 80% of the traffic is used: before that a reset mostly wastes it. */
export const runsLow = (info: SubscriptionInfo | null) =>
  info !== null &&
  info.transferEnable > 0 &&
  info.upload + info.download > info.transferEnable * 0.8

/** Null when no whole month is left; fails when the plugin is not installed or doesn't answer. */
export const fetchNextMonth = async (): Promise<NextMonth | null> => {
  const data = requireObject(
    await withFreshToken((token) =>
      askActiveDomain('/api/v1/month-cycle/status', token),
    ),
  )
  const next = {
    dropDays: toInt(data.drop_days),
    expiredAt: toInt(data.expired_at),
    newExpiredAt: toInt(data.advanced_expired_at),
    cycleEnd: toInt(data.cycle_end),
  }
  return data.can_advance === true && next.cycleEnd > 0 ? next : null
}

/** After a lost answer: the month ends at another time when the request did get through. */
const hasEntered = async (next: NextMonth) => {
  try {
    return (await fetchNextMonth())?.cycleEnd !== next.cycleEnd
  } catch {
    return false
  }
}

export const enterNextMonth = async (next: NextMonth) => {
  const { info } = cloudState.get()
  const exhausted =
    info !== null && subscriptionStatus(info) === 'trafficExhausted'
  let lost: UnconfirmedError | null = null
  try {
    await withFreshToken((token) =>
      postToPanel('/api/v1/month-cycle/advance', token, {
        cycle_end: String(next.cycleEnd),
      }),
    )
  } catch (error) {
    if (!(error instanceof UnconfirmedError)) {
      notifyError(error)
      markOutdated()
      await refreshInfo()
      return
    }
    lost = error
  }
  // The panel hands out no nodes while the traffic is used up; otherwise they stay the same.
  if (exhausted) await resync()
  else {
    markOutdated()
    await refreshInfo()
  }
  if (lost && !(await hasEntered(next))) notifyError(lost)
  else
    showNotice.success(
      exhausted
        ? '已进入下一个月，流量已重置。节点要过一两分钟才能恢复。'
        : '已进入下一个月，流量已重置。',
      8000,
    )
}
