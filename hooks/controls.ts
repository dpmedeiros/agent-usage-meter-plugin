import type { EngineInterface } from 'claude-code'

import type { UsageMeterLayout } from '../types'
import { stopAttempts } from './auto-attempts'
import type { Mod } from './mod'
import { quietly } from './quiet'
import { changeReading, pulse, readLayout, readReading, writeIsOn, writeLayout } from './state'
import {
  currentSessionId,
  keepAuto,
  loadAuto,
  loadReading,
  loadShared,
  rememberAuto,
  saveAuto,
  saveIsOn,
  saveLayout,
} from './store'
import type { AutoSetting, SharedKey } from './store'

// What a person's choices change. Each function changes the in-session value the band reads, then the store, and
// none of them throws for a store that fails: a value that cannot be saved stays this session's own (R16).

type Choice = { key: SharedKey; show: () => Promise<void>; save: () => Promise<boolean> }

/**
 * Makes a shared setting what the person chose. The change is counted and marked unsaved before anything is awaited,
 * so a read of the store that is under way cannot undo it. It stays marked until a save of this very change lands.
 */
async function choose(mod: Mod, { key, show, save }: Choice): Promise<void> {
  mod.writes += 1

  const number = mod.writes

  mod.unsaved.set(key, number)
  await show()

  if ((await save()) && mod.unsaved.get(key) === number) {
    mod.unsaved.delete(key)
  }
}

/** Shows or hides the band for every session. Hiding also ends the attempts of automatic compaction (M1, R17). */
export async function setBandOn($: EngineInterface, mod: Mod, isOn: boolean): Promise<void> {
  if (!isOn) {
    stopAttempts(mod.cycle)
  }

  await choose(mod, { key: 'isOn', show: () => writeIsOn($, isOn), save: () => saveIsOn($, isOn) })
}

/** Switches between the one-line and the one-row-per-limit band for every session (B4, B5). */
export async function toggleLayout($: EngineInterface, mod: Mod): Promise<void> {
  const layout: UsageMeterLayout = (await readLayout($)) === 'collapsed' ? 'expanded' : 'collapsed'

  await choose(mod, { key: 'layout', show: () => writeLayout($, layout), save: () => saveLayout($, layout) })
}

/** Turns automatic compaction on for this session, at `percent` or the session's last threshold or the default. */
export async function turnAutoOn($: EngineInterface, mod: Mod, percent?: number): Promise<AutoSetting> {
  const sessionId = await currentSessionId($)
  const current = await loadAuto($, mod.memory, sessionId)
  const setting = { isOn: true, percent: percent ?? current.percent ?? mod.defaultPercent }

  await keepSetting($, mod, sessionId, setting)

  return setting
}

/** Turns automatic compaction off for this session, keeping its threshold. Ends any attempts first (P4, R17). */
export async function turnAutoOff($: EngineInterface, mod: Mod): Promise<AutoSetting> {
  stopAttempts(mod.cycle)

  const sessionId = await currentSessionId($)
  const current = await loadAuto($, mod.memory, sessionId)
  const setting = current.percent === undefined ? { isOn: false } : { isOn: false, percent: current.percent }

  await keepSetting($, mod, sessionId, setting)

  return setting
}

/** The `auto` button: on when it is off, off when it is on (B4). */
export async function toggleAuto($: EngineInterface, mod: Mod): Promise<void> {
  const current = await loadAuto($, mod.memory, await currentSessionId($))

  await (current.isOn ? turnAutoOff($, mod) : turnAutoOn($, mod))
}

/** Remembers the setting and redraws before it is saved, so that a slow or failing store changes nothing here. */
async function keepSetting(
  $: EngineInterface,
  mod: Mod,
  sessionId: string | undefined,
  setting: AutoSetting,
): Promise<void> {
  rememberAuto(mod.memory, sessionId, setting)
  await pulse($)
  await saveAuto($, { sessionId, setting, now: await $.clock.now() })
}

// ---------------------------------------------------------------------------------------------------------------
// Loading what the store holds
// ---------------------------------------------------------------------------------------------------------------

/**
 * Takes the band's switch and layout from the store, which another session may have changed. Leaves alone a value
 * this session changed and could not save, and any value changed here while the store was being read: both are newer
 * than what the read found.
 */
export async function syncShared($: EngineInterface, mod: Mod): Promise<void> {
  const writesBefore = mod.writes
  const shared = await loadShared($)

  if (mod.writes !== writesBefore) {
    return
  }
  if (shared.isOn !== undefined && !mod.unsaved.has('isOn')) {
    await writeIsOn($, shared.isOn)
  }
  if (shared.layout !== undefined && !mod.unsaved.has('layout')) {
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

/**
 * The once-a-minute work (B6). It redraws first, so that a store that hangs cannot freeze the times, the context
 * figure or the session's setting on screen. The store work is skipped while an earlier tick's is still going.
 */
export async function tick($: EngineInterface, mod: Mod): Promise<void> {
  await pulse($)

  if (mod.isSyncing) {
    return
  }

  mod.isSyncing = true

  try {
    await quietly(() => syncShared($, mod))
    await quietly(async () => keepAuto($, await currentSessionId($), await $.clock.now()))
  } finally {
    mod.isSyncing = false
  }
}
