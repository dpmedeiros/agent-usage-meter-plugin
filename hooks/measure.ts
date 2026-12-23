import type { EngineInterface, SessionRateLimit } from 'claude-code'

import type { UsageMeterLimit } from '../types'
import { isShownKind } from './limits'
import type { Mod } from './mod'
import { detached } from './quiet'
import { changeReading, pulse } from './state'
import { saveReading } from './store'

/**
 * Takes what the engine measured into the reading the band shows, and saves a non-empty one for the next session
 * (L5). Every measurement counts, even one in which no figure moved: it is the time the figures were last known to be
 * true (R14). A report of no limits keeps the last reading but no longer calls it live, so the band says how old it is.
 *
 * Context is not kept here: the band reads it from the engine as it draws, so it cannot be out of date. This only
 * redraws the band.
 */
export async function recordMeasurement(
  $: EngineInterface,
  mod: Mod,
  rateLimits: readonly SessionRateLimit[],
): Promise<void> {
  try {
    await recordLimits($, mod, shownLimits(rateLimits))
  } finally {
    await pulse($)
  }
}

async function recordLimits($: EngineInterface, mod: Mod, limits: UsageMeterLimit[]): Promise<void> {
  if (limits.length === 0) {
    await changeReading($, held => (held === null ? null : { ...held, isLive: false }))

    return
  }

  const readAt = await $.clock.now()

  await changeReading($, () => ({ readAt, isLive: true, limits }))
  detached(() => saveReading($, mod.readingSaver, { readAt, limits }))
}

/** The limits the band shows, copied field by field: JSON data holds no undefined. */
function shownLimits(rateLimits: readonly SessionRateLimit[]): UsageMeterLimit[] {
  return rateLimits.filter(limit => isShownKind(limit.kind)).map(limitOf)
}

function limitOf({ kind, percentUsed, resetsAt }: SessionRateLimit): UsageMeterLimit {
  return resetsAt === undefined ? { kind, percentUsed } : { kind, percentUsed, resetsAt }
}
