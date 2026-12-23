import type { EngineInterface } from 'claude-code'

import { stopAttempts } from './auto-attempts'
import type { Mod } from './mod'
import { chooseAuto, chooseShared, choicesMade, refresh, settingWithThreshold } from './settings'
import { changeReading, pulse, readAuto, readReading } from './state'
import type { AutoSetting, HeldAuto } from './state'
import { currentSessionId, loadReading } from './store'

// What a person's choices change. A choice is held in `$.state` first and saved afterwards, so none of these waits for
// a save, and a store that fails or hangs changes nothing here (R16, R21). Only two things wait for a read of the
// store, and never the queue: `auto on` without a number and the `auto` button, which need the session's setting
// (M3, R22). A store that hangs holds up that one command or press and no other hook.

/** Shows or hides the band for every session. Hiding also ends the attempts of automatic compaction (M1, R17). */
export async function setBandOn($: EngineInterface, mod: Mod, isOn: boolean): Promise<void> {
  if (!isOn) {
    stopAttempts(mod.cycle)
  }

  await chooseShared($, mod.queue, { key: 'isOn', change: () => isOn })
}

/** Switches between the one-line and the one-row-per-limit band for every session (B4, B5). */
export async function toggleLayout($: EngineInterface, mod: Mod): Promise<void> {
  await chooseShared($, mod.queue, {
    key: 'layout',
    change: layout => (layout === 'collapsed' ? 'expanded' : 'collapsed'),
  })
}

/** Turns automatic compaction on for this session, at `percent` or the session's last threshold or the default. */
export async function turnAutoOn($: EngineInterface, mod: Mod, percent?: number): Promise<AutoSetting> {
  const sessionId = await knownSessionId($)
  const change = (held: HeldAuto | null): AutoSetting => ({
    isOn: true,
    percent: percent ?? held?.percent ?? mod.defaultPercent,
  })

  if (percent !== undefined) {
    return chooseAuto($, mod.queue, { sessionId, change })
  }

  // The wait for the threshold may be overtaken by a later choice, which then stands (R25).
  const after = choicesMade(await readAuto($, sessionId))

  await settingWithThreshold($, sessionId)

  return chooseAuto($, mod.queue, { sessionId, change, after })
}

/** Turns automatic compaction off for this session, keeping its threshold if known. Ends attempts first (P4, R17). */
export async function turnAutoOff($: EngineInterface, mod: Mod): Promise<AutoSetting> {
  stopAttempts(mod.cycle)

  const sessionId = await knownSessionId($)

  return chooseAuto($, mod.queue, { sessionId, change: heldOff })
}

function heldOff(held: HeldAuto | null): AutoSetting {
  return held?.percent === undefined ? { isOn: false } : { isOn: false, percent: held.percent }
}

/** The `auto` button: it does what its label offered, whatever is held now (B4, R23). */
export async function toggleAuto($: EngineInterface, mod: Mod, isAutoOn: boolean): Promise<void> {
  await (isAutoOn ? turnAutoOff($, mod) : turnAutoOn($, mod))

  // The band may have been drawn for the session that came before, whose setting this choice does not change.
  await pulse($)
}

/** The session now running. A setting belongs to a session ID, so there is nothing to change without one. */
async function knownSessionId($: EngineInterface): Promise<string> {
  const sessionId = await currentSessionId($)

  if (sessionId === undefined) {
    throw new Error('the engine cannot say which session this is')
  }

  return sessionId
}

/** Shows the saved reading until the engine reports one. A reading already held, live or not, is kept (L5). */
export async function loadSavedReading($: EngineInterface): Promise<void> {
  if ((await readReading($)) !== null) {
    return
  }

  const saved = await loadReading($)

  if (saved !== undefined) {
    await changeReading($, held => held ?? saved)
  }
}

/**
 * The once-a-minute work (B6). It redraws first, so that a store that hangs cannot freeze the times or the context
 * figure on screen. The refresh is skipped while an earlier step of store work is still going.
 */
export async function tick($: EngineInterface, mod: Mod): Promise<void> {
  await pulse($)

  if (mod.queue.waiting === 0) {
    await refresh($, mod.queue)
  }
}
