import type { EngineInterface } from 'claude-code'

import { detached, quietly } from './quiet'

export const WAIT_TOAST = 'Wait for the turn to finish, then press Compact.'

/** How the engine answered one request to compact. A refusal is a rejection, as while a turn runs. */
export type CompactOutcome = { kind: 'compacted' } | { kind: 'skipped'; reason: string } | { kind: 'refused' }

/** Asks the engine to compact once. Never rejects. */
export async function requestCompaction($: EngineInterface): Promise<CompactOutcome> {
  try {
    const result = await $.session.compact()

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
