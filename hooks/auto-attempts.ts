import type { EngineInterface, Timer, TurnCompleteInput } from 'claude-code'

import { requestCompaction, showToast, skipToast } from './compact-request'
import { shouldCompact } from './compaction'
import { detached } from './quiet'
import { readIsOn } from './state'
import { currentSessionId, loadAuto, loadSavedIsOn } from './store'
import type { AutoMemory, SharedKey } from './store'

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

/**
 * What automatic compaction reads. `unsaved` names the shared settings this session has changed and could not save:
 * for those, the saved value is older than this session's own.
 */
export type Auto = {
  cycle: Cycle
  memory: AutoMemory
  defaultPercent: number
  unsaved: ReadonlyMap<SharedKey, number>
}

/** Ends the attempts of the last turn: a main-conversation turn started, or automatic compaction went off (P4). */
export function stopAttempts(cycle: Cycle): void {
  cycle.epoch += 1
  cycle.retry?.cancel()
  cycle.retry = undefined
}

/**
 * Called as a turn completes (P3, R19). Returns at once; the decision and the compaction go on detached, and give up
 * if another turn starts or automatic compaction is turned off first. A subagent's turn, and a turn that was
 * interrupted or ended in an error or a refusal, start nothing.
 */
export function afterTurn($: EngineInterface, auto: Auto, turn: TurnCompleteInput): void {
  if (turn.agentId !== undefined || turn.isAborted || turn.reason !== 'answer') {
    return
  }

  const epoch = auto.cycle.epoch

  detached(() => decideAndCompact($, auto, epoch))
}

async function decideAndCompact($: EngineInterface, auto: Auto, epoch: number): Promise<void> {
  const setting = await loadAuto($, auto.memory, await currentSessionId($))

  if (!setting.isOn) {
    return
  }

  const { context } = await $.session.usage()
  const threshold = setting.percent ?? auto.defaultPercent

  if (shouldCompact(setting.isOn, context.percent, threshold)) {
    await attempt($, auto, { epoch, number: 1 })
  }
}

type Attempt = { epoch: number; number: number }

/**
 * One request. The saved on/off value is read first, so that `off` in another session applies at once (R18), and
 * the request goes only if nothing has overtaken it while that was read. A refusal is tried again a second later,
 * five requests in all (P4); a skip is not (P5).
 */
async function attempt($: EngineInterface, auto: Auto, { epoch, number }: Attempt): Promise<void> {
  const { cycle } = auto
  const isOn = await isBandOn($, auto)

  if (!isOn || cycle.epoch !== epoch || cycle.isRunning) {
    return
  }

  cycle.isRunning = true
  const outcome = await requestCompaction($)
  cycle.isRunning = false

  if (outcome.kind === 'skipped') {
    await showToast($, skipToast(outcome.reason))
  }
  if (outcome.kind === 'refused' && number < MAX_ATTEMPTS && cycle.epoch === epoch) {
    cycle.retry = $.clock.after(RETRY_MS, () => detached(() => attempt($, auto, { epoch, number: number + 1 })))
  }
}

/** The saved switch of the band; when it cannot be read, or this session's change is not saved, this session's own. */
async function isBandOn($: EngineInterface, auto: Auto): Promise<boolean> {
  const saved = await loadSavedIsOn($)
  const own = await readIsOn($)

  return auto.unsaved.has('isOn') ? own : (saved ?? own)
}
