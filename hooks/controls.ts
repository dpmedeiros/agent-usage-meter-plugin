import type { EngineInterface } from 'claude-code'

import type { UsageMeterLayout } from '../types'
import { stopAttempts } from './auto-compact'
import type { Mod } from './mod'
import { quietly } from './quiet'
import { currentSessionId } from './session'
import { changeReading, pulse, readLayout, readReading, writeIsOn, writeLayout } from './state'
import { keepAuto, loadAuto, loadReading, loadShared, saveAuto, saveIsOn, saveLayout } from './store'
import type { AutoSetting } from './store'

// What a person's choices change. Each function changes the in-session value the band reads, then the store, and
// none of them throws for a store that fails.

/** Shows or hides the band for every session. Hiding also ends the attempts of automatic compaction (M1). */
export async function setBandOn($: EngineInterface, mod: Mod, isOn: boolean): Promise<void> {
  mod.writes += 1
  await writeIsOn($, isOn)
  await saveIsOn($, isOn)

  if (!isOn) {
    stopAttempts(mod.cycle)
  }
}

/** Switches between the one-line and the one-row-per-limit band for every session (B4, B5). */
export async function toggleLayout($: EngineInterface, mod: Mod): Promise<void> {
  const layout: UsageMeterLayout = (await readLayout($)) === 'collapsed' ? 'expanded' : 'collapsed'

  mod.writes += 1
  await writeLayout($, layout)
  await saveLayout($, layout)
}

/** Turns automatic compaction on for this session, at `percent` or the session's last threshold or the default. */
export async function turnAutoOn($: EngineInterface, mod: Mod, percent?: number): Promise<AutoSetting> {
  const sessionId = await currentSessionId($)
  const current = await loadAuto($, mod.memory, sessionId)
  const setting = { isOn: true, percent: percent ?? current.percent ?? mod.defaultPercent }

  await keepSetting($, mod, sessionId, setting)

  return setting
}

/** Turns automatic compaction off for this session, keeping its threshold, and ends any attempts (P4). */
export async function turnAutoOff($: EngineInterface, mod: Mod): Promise<AutoSetting> {
  const sessionId = await currentSessionId($)
  const current = await loadAuto($, mod.memory, sessionId)
  const setting = current.percent === undefined ? { isOn: false } : { isOn: false, percent: current.percent }

  stopAttempts(mod.cycle)
  await keepSetting($, mod, sessionId, setting)

  return setting
}

/** The `auto` button: on when it is off, off when it is on (B4). */
export async function toggleAuto($: EngineInterface, mod: Mod): Promise<void> {
  const current = await loadAuto($, mod.memory, await currentSessionId($))

  await (current.isOn ? turnAutoOff($, mod) : turnAutoOn($, mod))
}

async function keepSetting(
  $: EngineInterface,
  mod: Mod,
  sessionId: string | undefined,
  setting: AutoSetting,
): Promise<void> {
  await saveAuto($, mod.memory, { sessionId, setting, now: await $.clock.now() })
  await pulse($)
}

// ---------------------------------------------------------------------------------------------------------------
// Loading what the store holds
// ---------------------------------------------------------------------------------------------------------------

/** Takes the band's switch and layout from the store, which another session may have changed. */
export async function syncShared($: EngineInterface, mod: Mod): Promise<void> {
  const writesBefore = mod.writes
  const shared = await loadShared($)

  // A change made here while the store was being read is newer than what the read found.
  if (mod.writes !== writesBefore) {
    return
  }
  if (shared.isOn !== undefined) {
    await writeIsOn($, shared.isOn)
  }
  if (shared.layout !== undefined) {
    await writeLayout($, shared.layout)
  }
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

/** The once-a-minute work: refresh what the clock and other sessions change, then redraw (B6). */
export async function tick($: EngineInterface, mod: Mod): Promise<void> {
  await quietly(() => syncShared($, mod))
  await quietly(async () => keepAuto($, await currentSessionId($), await $.clock.now()))
  await pulse($)
}
