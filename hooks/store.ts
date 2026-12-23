import type { EngineInterface } from 'claude-code'

import type { UsageMeterLayout, UsageMeterLimit, UsageMeterReading } from '../types'
import { isThreshold } from './compaction'

// What survives a restart, shared by every session. Each function here swallows a store failure (C3) and says so in
// its result, so that a store that rejects costs the mod its memory and nothing else.
const KEY_IS_ON = 'isOn'
const KEY_LAYOUT = 'layout'
const KEY_READING = 'reading'
const KEY_AUTO = 'auto'

const DAY_MS = 86_400_000
const MAX_ENTRY_AGE_MS = 90 * DAY_MS
const MAX_ENTRIES = 100
const TOUCH_AFTER_MS = DAY_MS
const WRITE_ATTEMPTS = 5

/** A session's automatic compaction: whether it is on, and the threshold last chosen for it, if any. */
export type AutoSetting = { isOn: boolean; percent?: number }

/** What this process knows of each session's setting, for a store that fails. Lost on a hot reload. */
export type AutoMemory = Map<string, AutoSetting>

type AutoEntry = AutoSetting & { id: string; touchedAt: number }

export type Shared = { isOn?: boolean; layout?: UsageMeterLayout }

/** A setting every session shares. */
export type SharedKey = keyof Shared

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
// Settings for every session (M1, B5)
// ---------------------------------------------------------------------------------------------------------------

/** The saved band switch, or undefined when it is unset, invalid or unreadable. */
export async function loadSavedIsOn($: EngineInterface): Promise<boolean | undefined> {
  const isOn = await attempt(() => $.store.get(KEY_IS_ON))

  return typeof isOn === 'boolean' ? isOn : undefined
}

/** The saved band switch and layout; a value that is unset, invalid or unreadable is left out. */
export async function loadShared($: EngineInterface): Promise<Shared> {
  const isOn = await loadSavedIsOn($)
  const layout = await attempt(() => $.store.get(KEY_LAYOUT))
  const shared: Shared = {}

  if (isOn !== undefined) {
    shared.isOn = isOn
  }
  if (layout === 'collapsed' || layout === 'expanded') {
    shared.layout = layout
  }

  return shared
}

/** Each save says whether it landed: a value that did not stays this session's own (R16). */
export async function saveIsOn($: EngineInterface, isOn: boolean): Promise<boolean> {
  return succeeds(() => $.store.set(KEY_IS_ON, isOn))
}

export async function saveLayout($: EngineInterface, layout: UsageMeterLayout): Promise<boolean> {
  return succeeds(() => $.store.set(KEY_LAYOUT, layout))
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

/** The setting of a session: this process's memory first, then the store; off when there is neither. */
export async function loadAuto(
  $: EngineInterface,
  memory: AutoMemory,
  sessionId: string | undefined,
): Promise<AutoSetting> {
  if (sessionId === undefined) {
    return { isOn: false }
  }

  const remembered = memory.get(sessionId)
  if (remembered !== undefined) {
    return remembered
  }

  const entries = await attempt(async () => parseEntries(await $.store.get(KEY_AUTO)))
  const entry = entries?.find(candidate => candidate.id === sessionId)

  return entry === undefined ? { isOn: false } : settingOf(entry)
}

/** Remembers a session's setting at once, for this process, whether or not it can be saved (R16). */
export function rememberAuto(memory: AutoMemory, sessionId: string | undefined, setting: AutoSetting): void {
  if (sessionId !== undefined) {
    memory.set(sessionId, setting)
  }
}

/** Saves a session's setting. A session whose ID is unknown has it in memory alone. Never rejects. */
export async function saveAuto(
  $: EngineInterface,
  change: { sessionId: string | undefined; setting: AutoSetting; now: number },
): Promise<void> {
  const { sessionId, setting, now } = change

  if (sessionId !== undefined) {
    await changeEntries($, now, entries => withEntry(entries, entryOf(sessionId, setting, now)))
  }
}

/** Marks a saved session setting as in use, when it has not been touched for a day. */
export async function keepAuto($: EngineInterface, sessionId: string | undefined, now: number): Promise<void> {
  const entries = await attempt(async () => parseEntries(await $.store.get(KEY_AUTO)))

  if (touched(entries ?? [], sessionId, now) !== undefined) {
    await changeEntries($, now, latest => touched(latest, sessionId, now))
  }
}

function withEntry(entries: AutoEntry[], added: AutoEntry): AutoEntry[] {
  return [...entries.filter(entry => entry.id !== added.id), added]
}

function touched(entries: AutoEntry[], sessionId: string | undefined, now: number): AutoEntry[] | undefined {
  const own = entries.find(entry => entry.id === sessionId)

  if (own === undefined || now - own.touchedAt < TOUCH_AFTER_MS) {
    return undefined
  }

  return entries.map(entry => (entry === own ? { ...entry, touchedAt: now } : entry))
}

function entryOf(id: string, setting: AutoSetting, touchedAt: number): AutoEntry {
  const entry: AutoEntry = { id, isOn: setting.isOn, touchedAt }

  if (setting.percent !== undefined) {
    entry.percent = setting.percent
  }

  return entry
}

function settingOf(entry: AutoEntry): AutoSetting {
  return entry.percent === undefined ? { isOn: entry.isOn } : { isOn: entry.isOn, percent: entry.percent }
}

/**
 * Reads the entries, applies `change` and writes the result only if no other session wrote meanwhile, trying again
 * if one did. A `change` that answers undefined writes nothing.
 */
async function changeEntries(
  $: EngineInterface,
  now: number,
  change: (entries: AutoEntry[]) => AutoEntry[] | undefined,
): Promise<void> {
  for (let tries = 0; tries < WRITE_ATTEMPTS; tries += 1) {
    const isDone = await attempt(() => writeEntries($, now, change))

    if (isDone !== false) {
      return
    }
  }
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
