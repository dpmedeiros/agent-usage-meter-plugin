import type { EngineInterface } from 'claude-code'

import type { UsageMeterHeld } from '../types'
import { enqueue } from './queue'
import type { Queue } from './queue'
import { detached, quietly } from './quiet'
import { changeAuto, changeShared, readAuto, readShared } from './state'
import type { AutoSetting, HeldAuto, Shared, SharedKey, SharedValues } from './state'
import { currentSessionId, keepAuto, loadSavedAuto, loadShared, saveAuto, saveShared } from './store'
import type { SavedShared } from './store'

// How the settings are held. `$.state` decides what a session shows, and survives a hot reload. A choice is held there
// at once, marked unsaved, and saved afterwards. Saves and refreshes run in the queue, one step at a time, so a refresh
// cannot overlap a save and saves land in order. A step reads what is held when it runs, and the store's older value
// never replaces a value marked unsaved: that is decided inside the write of the held value, so no read that began
// earlier can undo it. Loading a session's setting is only a read, outside the queue; it fills in a setting only if
// none is held when it lands.

const SHARED_KEYS: readonly SharedKey[] = ['isOn', 'layout']

// ---------------------------------------------------------------------------------------------------------------
// Choices
// ---------------------------------------------------------------------------------------------------------------

/**
 * Holds a new value of a shared setting, from the one held, and has it saved. Resolves once it is held: it waits for
 * no store work.
 */
export async function chooseShared<K extends SharedKey>(
  $: EngineInterface,
  queue: Queue,
  choice: { key: K; change: (value: SharedValues[K]) => SharedValues[K] },
): Promise<void> {
  const { key, change } = choice

  await changeShared($, held => withHeld(held, key, { value: change(held[key].value), isUnsaved: true }))
  detached(() => enqueue(queue, () => saveSharedHeld($)))
}

/**
 * Holds a session's new setting, from the one held, and has it saved. Resolves the setting held, without waiting for
 * any store work. A choice that waited first passes `after`, the count of choices it saw before waiting: if a later
 * choice was made meanwhile, that one stands, nothing is changed, and the setting held is what resolves (R25). The
 * check is made in the same write as the change, so no other choice can come between.
 */
export async function chooseAuto(
  $: EngineInterface,
  queue: Queue,
  choice: { sessionId: string; change: (held: HeldAuto | null) => AutoSetting; after?: number },
): Promise<HeldAuto> {
  const { sessionId, change, after } = choice
  const held = await changeAuto($, sessionId, current =>
    isOvertaken(current, after) && current !== null ? current : chosen(current, change),
  )

  detached(() => enqueue(queue, () => saveAutoHeld($, sessionId)))

  return held
}

/** How many choices have been made for the session so far. Loading and saving a setting are not choices. */
export function choicesMade(held: HeldAuto | null): number {
  return held?.choices ?? 0
}

function isOvertaken(current: HeldAuto | null, after: number | undefined): boolean {
  return after !== undefined && choicesMade(current) !== after
}

function chosen(current: HeldAuto | null, change: (held: HeldAuto | null) => AutoSetting): HeldAuto {
  return { ...change(current), isUnsaved: true, choices: choicesMade(current) + 1 }
}

// ---------------------------------------------------------------------------------------------------------------
// Reading a session's setting
// ---------------------------------------------------------------------------------------------------------------

/**
 * A session's held setting, read from the store first if none is held. Null if none is held and the store cannot be
 * read. The read is outside the queue, and what it read is adopted only if nothing is held when it lands.
 */
export async function settingOf($: EngineInterface, sessionId: string): Promise<HeldAuto | null> {
  return (await readAuto($, sessionId)) ?? loadedAuto($, sessionId)
}

/** Like `settingOf`, but also reads when the held setting has no threshold, which `auto on` needs (M3). */
export async function settingWithThreshold($: EngineInterface, sessionId: string): Promise<HeldAuto | null> {
  const held = await readAuto($, sessionId)

  return held?.percent === undefined ? loadedAuto($, sessionId) : held
}

async function loadedAuto($: EngineInterface, sessionId: string): Promise<HeldAuto | null> {
  const saved = await loadSavedAuto($, sessionId)

  if (saved === undefined) {
    return readAuto($, sessionId)
  }

  return changeAuto($, sessionId, held => adoptSavedAuto(held, saved))
}

/** A setting held already is a choice and gains only a threshold. The read is of a session ID, so lands in its own. */
function adoptSavedAuto(held: HeldAuto | null, saved: AutoSetting): HeldAuto {
  if (held === null) {
    return { ...saved, isUnsaved: false }
  }

  return held.percent === undefined && saved.percent !== undefined ? { ...held, percent: saved.percent } : held
}

// ---------------------------------------------------------------------------------------------------------------
// The refresh, once a minute and at the start of a session
// ---------------------------------------------------------------------------------------------------------------

/**
 * Queues a refresh: saves what is still unsaved, and takes from the store what another session may have changed. A
 * value held unsaved is never replaced. Resolves when the step is over.
 */
export function refresh($: EngineInterface, queue: Queue): Promise<void> {
  return enqueue(queue, async () => {
    await quietly(() => syncShared($))
    await quietly(() => syncAuto($))
  })
}

async function syncShared($: EngineInterface): Promise<void> {
  await saveSharedHeld($)

  const saved = await loadShared($)

  await changeShared($, held => adoptSaved(held, saved))
}

function adoptSaved(held: Shared, saved: SavedShared): Shared {
  return { isOn: adoptValue(held.isOn, saved.isOn), layout: adoptValue(held.layout, saved.layout) }
}

function adoptValue<T>(held: UsageMeterHeld<T>, saved: T | undefined): UsageMeterHeld<T> {
  return held.isUnsaved || saved === undefined ? held : { value: saved, isUnsaved: false }
}

/** The running session's setting: loaded if none is held, saved if it is unsaved, and kept in use in the store. */
async function syncAuto($: EngineInterface): Promise<void> {
  const sessionId = await currentSessionId($)

  if (sessionId === undefined) {
    return
  }

  const held = await readAuto($, sessionId)

  if (held === null) {
    await loadedAuto($, sessionId)
  } else if (held.isUnsaved) {
    await saveAutoHeld($, sessionId)
  }

  await keepAuto($, sessionId, await $.clock.now())
}

// ---------------------------------------------------------------------------------------------------------------
// Saving what is held, inside a step of the queue
// ---------------------------------------------------------------------------------------------------------------

async function saveSharedHeld($: EngineInterface): Promise<void> {
  const held = await readShared($)

  for (const key of SHARED_KEYS) {
    await saveOne($, key, held[key])
  }
}

/** Saves a shared setting that is unsaved. The marker goes only if the value saved is still the one held. */
async function saveOne<K extends SharedKey>(
  $: EngineInterface,
  key: K,
  held: UsageMeterHeld<SharedValues[K]>,
): Promise<void> {
  if (!held.isUnsaved || !(await saveShared($, key, held.value))) {
    return
  }

  const saved = { ...held, isUnsaved: false }

  await changeShared($, now => (now[key].value === held.value ? withHeld(now, key, saved) : now))
}

function withHeld<K extends SharedKey>(shared: Shared, key: K, held: UsageMeterHeld<SharedValues[K]>): Shared {
  return { ...shared, [key]: held }
}

/** Saves a session's setting that is unsaved. The marker goes only if what is held now is what was saved. */
async function saveAutoHeld($: EngineInterface, sessionId: string): Promise<void> {
  const held = await readAuto($, sessionId)

  if (held === null || !held.isUnsaved) {
    return
  }

  const isSaved = await saveAuto($, { sessionId, setting: held, now: await $.clock.now() })

  if (isSaved) {
    await changeAuto($, sessionId, now => (now !== null && isCoveredBy(held, now) ? { ...now, isUnsaved: false } : now))
  }
}

/** Whether a setting that was saved leaves the one now held nothing more to save. */
function isCoveredBy(saved: HeldAuto, now: HeldAuto): boolean {
  return now.isOn === saved.isOn && (saved.percent === undefined || saved.percent === now.percent)
}
