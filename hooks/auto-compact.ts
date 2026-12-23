import type { EngineInterface, Timer } from 'claude-code'

import { requestCompaction, showToast, skipToast } from './compact'
import { shouldCompact } from './compaction'
import { currentSessionId } from './session'
import { loadAuto } from './store'
import type { AutoMemory } from './store'
import { readIsOn } from './state'
import { detached } from './quiet'

const RETRY_MS = 1000
const MAX_ATTEMPTS = 5

/**
 * What automatic compaction is doing in this process. `epoch` counts the events that end the attempts of the last
 * turn (P4), so that an attempt waiting on anything can tell it has been overtaken. `isRunning` is true while a
 * request of ours is with the engine (P5).
 */
export type Cycle = { epoch: number; isRunning: boolean; retry?: Timer }

export function createCycle(): Cycle {
  return { epoch: 0, isRunning: false }
}

export type Auto = { cycle: Cycle; memory: AutoMemory; defaultPercent: number }

/** Ends the attempts of the last turn: a main-conversation turn started, or automatic compaction went off (P4). */
export function stopAttempts(cycle: Cycle): void {
  cycle.epoch += 1
  cycle.retry?.cancel()
  cycle.retry = undefined
}

/**
 * Called as a main-conversation turn completes (P3). Returns at once; the decision and the compaction go on
 * detached, and give up if another turn starts or automatic compaction is turned off first.
 */
export function afterMainTurn($: EngineInterface, auto: Auto): void {
  const epoch = auto.cycle.epoch

  detached(() => decideAndCompact($, auto, epoch))
}

async function decideAndCompact($: EngineInterface, auto: Auto, epoch: number): Promise<void> {
  if (!(await readIsOn($))) {
    return
  }

  const setting = await loadAuto($, auto.memory, await currentSessionId($))

  if (!setting.isOn) {
    return
  }

  const { context } = await $.session.usage()
  const threshold = setting.percent ?? auto.defaultPercent

  if (shouldCompact(setting.isOn, context.percent, threshold) && canStart(auto.cycle, epoch)) {
    await attempt($, auto.cycle, { epoch, number: 1 })
  }
}

function canStart(cycle: Cycle, epoch: number): boolean {
  return cycle.epoch === epoch && !cycle.isRunning
}

type Attempt = { epoch: number; number: number }

/** One request. A refusal is tried again a second later, five requests in all (P4); a skip is not (P5). */
async function attempt($: EngineInterface, cycle: Cycle, { epoch, number }: Attempt): Promise<void> {
  cycle.isRunning = true
  const outcome = await requestCompaction($)
  cycle.isRunning = false

  if (outcome.kind === 'skipped') {
    await showToast($, skipToast(outcome.reason))
  }
  if (outcome.kind === 'refused' && number < MAX_ATTEMPTS && cycle.epoch === epoch) {
    cycle.retry = $.clock.after(RETRY_MS, () => detached(() => retry($, cycle, { epoch, number: number + 1 })))
  }
}

async function retry($: EngineInterface, cycle: Cycle, next: Attempt): Promise<void> {
  if (canStart(cycle, next.epoch)) {
    await attempt($, cycle, next)
  }
}
