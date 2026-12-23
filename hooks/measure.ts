import type { EngineInterface, SessionContextUsage, SessionRateLimit } from 'claude-code'

import type { UsageMeterLimit } from '../types'
import { isShownKind } from './limits'
import { detached } from './quiet'
import { changeReading, writeContextPercent } from './state'
import { saveReading } from './store'

/** What the engine measured: the units of `$.session.usage()` the band reads. */
export type Figures = { rateLimits: readonly SessionRateLimit[]; context: SessionContextUsage }

/** Which of the units moved since the last measurement. */
export type Moved = { isRateLimits: boolean; isContext: boolean }

/**
 * Takes the figures into what the band reads, and saves a non-empty reading of limits for the next session (L5).
 * A report of no limits keeps the last reading but no longer calls it live, so the band says how old it is.
 */
export async function recordFigures($: EngineInterface, figures: Figures, moved: Moved): Promise<void> {
  if (moved.isContext) {
    await writeContextPercent($, figures.context.percent ?? null)
  }
  if (moved.isRateLimits) {
    await recordLimits($, shownLimits(figures.rateLimits))
  }
}

async function recordLimits($: EngineInterface, limits: UsageMeterLimit[]): Promise<void> {
  if (limits.length === 0) {
    await changeReading($, held => (held === null ? null : { ...held, isLive: false }))

    return
  }

  const readAt = await $.clock.now()

  await changeReading($, () => ({ readAt, isLive: true, limits }))
  detached(() => saveReading($, readAt, limits))
}

/** The limits the band shows, copied field by field: JSON data holds no undefined. */
function shownLimits(rateLimits: readonly SessionRateLimit[]): UsageMeterLimit[] {
  return rateLimits.filter(limit => isShownKind(limit.kind)).map(limitOf)
}

function limitOf({ kind, percentUsed, resetsAt }: SessionRateLimit): UsageMeterLimit {
  return resetsAt === undefined ? { kind, percentUsed } : { kind, percentUsed, resetsAt }
}
