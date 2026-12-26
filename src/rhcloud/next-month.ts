import { showNotice } from '@/services/notice-service'

import { notifyError, refreshInfo, resync } from './cloud-state'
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

/** Null when no whole month is left, or when the plugin is not installed or doesn't answer. */
export const fetchNextMonth = async (): Promise<NextMonth | null> => {
  try {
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
  } catch {
    return null
  }
}

export const enterNextMonth = async (next: NextMonth) => {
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
  // Only works with traffic left, so it also tells whether a lost answer was a yes.
  const synced = await resync()
  if (lost && !synced) notifyError(lost)
  else
    showNotice.success(
      '已进入下一个月，流量已重置。节点要过一两分钟才能恢复。',
      8000,
    )
}
