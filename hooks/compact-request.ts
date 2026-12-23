import type { EngineInterface } from 'claude-code'

import { detached, quietly } from './quiet'
import { pulse } from './state'

export const WAIT_TOAST = 'Wait for the turn to finish, then press Compact.'

/**
 * How long after a compaction the engine is given to drop its context figure. It drops it only once every
 * `session.compact` hook has returned, and raises no event for it, so the band reads it again after this wait (R15).
 */
const CONTEXT_DROP_MS = 500

/** How the engine answered one request to compact. A refusal is a rejection, as while a turn runs. */
export type CompactOutcome = { kind: 'compacted' } | { kind: 'skipped'; reason: string } | { kind: 'refused' }

/**
 * Asks the engine to compact once. Never rejects. The mod's own `session.compact` hook does not hear a request the
 * mod makes, so this redraws the band itself when the compaction ends.
 */
export async function requestCompaction($: EngineInterface): Promise<CompactOutcome> {
  try {
    const result = await $.session.compact()

    redrawAfterCompaction($)

    return result.skip === undefined ? { kind: 'compacted' } : { kind: 'skipped', reason: result.skip }
  } catch {
    return { kind: 'refused' }
  }
}

export function skipToast(reason: string): string {
  return `Compact skipped: ${reason}`
}

export async function showToast($: EngineInterface, text: string): Promise<void> {
  await quietly(async () => $.ui.toast(text))
}

/** The `Compact` button (P1). Returns at once: a compaction outlasts a press hook's time budget. */
export function pressCompact($: EngineInterface): void {
  detached(() => compactAndReport($))
}

async function compactAndReport($: EngineInterface): Promise<void> {
  const outcome = await requestCompaction($)

  if (outcome.kind === 'refused') {
    await showToast($, WAIT_TOAST)
  }
  if (outcome.kind === 'skipped') {
    await showToast($, skipToast(outcome.reason))
  }
}

/**
 * Redraws the band as a compaction ends, so that it shows the engine's context figure as it stands then, and once
 * more after the engine has had time to drop it. Returns at once.
 */
export function redrawAfterCompaction($: EngineInterface): void {
  detached(async () => {
    await pulse($)
    $.clock.after(CONTEXT_DROP_MS, () => detached(() => pulse($)))
  })
}
