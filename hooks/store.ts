import type { EngineInterface } from 'claude-code'

import type { UsageMeterLimit, UsageMeterReading } from '../types'
import { isThreshold } from './compaction'
import type { AutoSetting, SharedKey, SharedValues } from './state'

// What survives a restart. Each function here swallows a store failure (C3) and says so in its result, so that a store
// that rejects costs the mod its saved settings and nothing else. Nothing here decides what a session shows: `$.state`
// does, and the store is read to fill it and written to keep it.
const KEY_READING = 'reading'
const KEY_AUTO = 'auto'

const DAY_MS = 86_400_000
const MAX_ENTRY_AGE_MS = 90 * DAY_MS
const MAX_ENTRIES = 100
const TOUCH_AFTER_MS = DAY_MS
const WRITE_ATTEMPTS = 5

type AutoEntry = AutoSetting & { id: string; touchedAt: number }

/** The saved values of the shared settings; one that is unset, invalid or unreadable is left out. */
export type SavedShared = Partial<SharedValues>

async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work()
  } catch {
    return undefined
  }
}

/** Whether `work` finished without failing. */
async function succeeds(work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work()

    return true
  } catch {
    return false
  }
}

/** The ID of the session now running, which `/clear` and `/resume` change; undefined when the engine cannot say. */
export async function currentSessionId($: EngineInterface): Promise<string | undefined> {
  return attempt(() => $.session.id())
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

// ---------------------------------------------------------------------------------------------------------------
// Settings for every session (M1, B5). The store key of each is its name.
// ---------------------------------------------------------------------------------------------------------------

/** The saved band switch, or undefined when it is unset, invalid or unreadable. */
export async function loadSavedIsOn($: EngineInterface): Promise<boolean | undefined> {
  const isOn = await attempt(() => $.store.get('isOn'))

  return typeof isOn === 'boolean' ? isOn : undefined
}

/** The saved band switch and layout. */
export async function loadShared($: EngineInterface): Promise<SavedShared> {
  const isOn = await loadSavedIsOn($)
  const layout = await attempt(() => $.store.get('layout'))
  const saved: SavedShared = {}

  if (isOn !== undefined) {
    saved.isOn = isOn
  }
  if (layout === 'collapsed' || layout === 'expanded') {
    saved.layout = layout
  }

  return saved
}

/** Saves one shared setting, and says whether it landed: a value that did not stays this session's own (R16). */
export async function saveShared<K extends SharedKey>(
  $: EngineInterface,
  key: K,
  value: SharedValues[K],
): Promise<boolean> {
  return succeeds(() => $.store.set(key, value))
}

// ---------------------------------------------------------------------------------------------------------------
// The saved reading (L5)
// ---------------------------------------------------------------------------------------------------------------

/** The latest saved reading, marked as not live, or undefined when there is none or it cannot be read. */
export async function loadReading($: EngineInterface): Promise<UsageMeterReading | undefined> {
  const saved = await attempt(() => $.store.get(KEY_READING))

  if (!isRecord(saved) || typeof saved.readAt !== 'number' || !Array.isArray(saved.limits)) {
    return undefined
  }

  const limits = saved.limits.filter(isLimit)

  return limits.length === 0 ? undefined : { readAt: saved.readAt, isLive: false, limits }
}

/** Writes one reading at a time, so that a slow write cannot land after a newer one. */
export type ReadingSaver = { isWriting: boolean; waiting?: SavedReading }

type SavedReading = { readAt: number; limits: UsageMeterLimit[] }

export function createReadingSaver(): ReadingSaver {
  return { isWriting: false }
}

/** Saves the reading, or leaves it as the next one to save while an earlier write is still going. Never rejects. */
export async function saveReading($: EngineInterface, saver: ReadingSaver, reading: SavedReading): Promise<void> {
  if (saver.isWriting) {
    saver.waiting = reading

    return
  }

  saver.isWriting = true

  try {
    let next: SavedReading | undefined = reading

    while (next !== undefined) {
      const writing: SavedReading = next

      saver.waiting = undefined
      await attempt(() => $.store.set(KEY_READING, writing))
      next = saver.waiting
    }
  } finally {
    saver.isWriting = false
  }
}

function isLimit(value: unknown): value is UsageMeterLimit {
  if (!isRecord(value)) {
    return false
  }

  const isResetValid = value.resetsAt === undefined || typeof value.resetsAt === 'string'

  return typeof value.kind === 'string' && typeof value.percentUsed === 'number' && isResetValid
}

// ---------------------------------------------------------------------------------------------------------------
// Settings per session (P2)
// ---------------------------------------------------------------------------------------------------------------
// One store key holds a list of entries, one per session ID. The list stays bounded: an entry not touched for 90 days
// is dropped, and so is the oldest once there are more than 100. A session that stays open refreshes its own entry
// once a day, at the start of the session and when it changes its setting.

/** A session's saved setting: off when it has none, undefined when the store cannot be read. */
export async function loadSavedAuto($: EngineInterface, sessionId: string): Promise<AutoSetting | undefined> {
  const entries = await attempt(async () => parseEntries(await $.store.get(KEY_AUTO)))

  if (entries === undefined) {
    return undefined
  }

  const entry = entries.find(candidate => candidate.id === sessionId)

  return entry === undefined ? { isOn: false } : settingOf(entry)
}

/**
 * Saves a session's setting, and says whether it landed. A setting that has no threshold keeps the one saved for the
 * session, if any.
 */
export async function saveAuto(
  $: EngineInterface,
  change: { sessionId: string; setting: AutoSetting; now: number },
): Promise<boolean> {
  const { sessionId, setting, now } = change

  return changeEntries($, now, entries => withEntry(entries, entryOf(sessionId, setting, entries, now)))
}

/** Marks a saved session setting as in use, when it has not been touched for a day. */
export async function keepAuto($: EngineInterface, sessionId: string, now: number): Promise<void> {
  const entries = await attempt(async () => parseEntries(await $.store.get(KEY_AUTO)))

  if (touched(entries ?? [], sessionId, now) !== undefined) {
    await changeEntries($, now, latest => touched(latest, sessionId, now))
  }
}

function withEntry(entries: AutoEntry[], added: AutoEntry): AutoEntry[] {
  return [...entries.filter(entry => entry.id !== added.id), added]
}

function touched(entries: AutoEntry[], sessionId: string, now: number): AutoEntry[] | undefined {
  const own = entries.find(entry => entry.id === sessionId)

  if (own === undefined || now - own.touchedAt < TOUCH_AFTER_MS) {
    return undefined
  }

  return entries.map(entry => (entry === own ? { ...entry, touchedAt: now } : entry))
}

function entryOf(id: string, setting: AutoSetting, entries: AutoEntry[], touchedAt: number): AutoEntry {
  const entry: AutoEntry = { id, isOn: setting.isOn, touchedAt }
  const percent = setting.percent ?? entries.find(saved => saved.id === id)?.percent

  if (percent !== undefined) {
    entry.percent = percent
  }

  return entry
}

function settingOf(entry: AutoEntry): AutoSetting {
  return entry.percent === undefined ? { isOn: entry.isOn } : { isOn: entry.isOn, percent: entry.percent }
}

/**
 * Reads the entries, applies `change` and writes the result only if no other session wrote meanwhile, trying again
 * if one did. A `change` that answers undefined writes nothing. Says whether the store ended up as `change` made it.
 */
async function changeEntries(
  $: EngineInterface,
  now: number,
  change: (entries: AutoEntry[]) => AutoEntry[] | undefined,
): Promise<boolean> {
  for (let tries = 0; tries < WRITE_ATTEMPTS; tries += 1) {
    const isDone = await attempt(() => writeEntries($, now, change))

    if (isDone !== false) {
      return isDone === true
    }
  }

  return false
}

/** One compare-and-set round. False means another session wrote first; true or undefined, nothing more to do. */
async function writeEntries(
  $: EngineInterface,
  now: number,
  change: (entries: AutoEntry[]) => AutoEntry[] | undefined,
): Promise<boolean> {
  const held = await $.store.get(KEY_AUTO, { isVersioned: true })
  const changed = change(parseEntries(held.value))

  if (changed === undefined) {
    return true
  }

  const result = await $.store.set(KEY_AUTO, prune(changed, now), { ifVersion: held.version })

  return result.isSet
}

function prune(entries: AutoEntry[], now: number): AutoEntry[] {
  const recent = entries.filter(entry => now - entry.touchedAt <= MAX_ENTRY_AGE_MS)

  return recent.sort((a, b) => b.touchedAt - a.touchedAt).slice(0, MAX_ENTRIES)
}

function parseEntries(value: unknown): AutoEntry[] {
  return Array.isArray(value) ? value.filter(isAutoEntry) : []
}

function isAutoEntry(value: unknown): value is AutoEntry {
  if (!isRecord(value)) {
    return false
  }

  const isPercentValid = value.percent === undefined || isThreshold(value.percent)

  return (
    typeof value.id === 'string' &&
    typeof value.isOn === 'boolean' &&
    typeof value.touchedAt === 'number' &&
    isPercentValid
  )
}
