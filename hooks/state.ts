import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { UsageMeterHeld, UsageMeterHeldAuto, UsageMeterLayout, UsageMeterReading } from '../types'

// What the mod holds, kept by the engine so that a hot reload keeps it. The contract is types/index.d.ts. The engine
// lists the values a module reads and writes by scanning it, so every read and write of these atoms is in this file.
// A shaped atom names the form it is kept in: code that expects another form finds the value absent, not wrong.
const SHAPE = 'v1'

/** A session's automatic compaction: whether it is on, and the threshold last chosen for it, if one is known. */
export type AutoSetting = { isOn: boolean; percent?: number }

/** A session's setting as held. While `isUnsaved` is true no saved value replaces it (R16). */
export type HeldAuto = UsageMeterHeldAuto

/** The settings every session shares. */
export type SharedValues = { isOn: boolean; layout: UsageMeterLayout }

export type SharedKey = keyof SharedValues

/** The shared settings as held, each with whether the store still has to be given it. */
export type Shared = { [K in SharedKey]: UsageMeterHeld<SharedValues[K]> }

const INITIAL_SHARED: Shared = {
  isOn: { value: true, isUnsaved: false },
  layout: { value: 'collapsed', isUnsaved: false },
}

const sharedAtom = atom({ plugin: 'usage-meter', key: 'shared' } as const, INITIAL_SHARED, { shape: SHAPE })
const readingAtom = atom({ plugin: 'usage-meter', key: 'reading' } as const, null)
const pulseAtom = atom({ plugin: 'usage-meter', key: 'pulse' } as const, 0)

/** One session's setting is the family member with its ID: null until the setting has been loaded or chosen. */
const autoRef = { plugin: 'usage-meter', key: 'auto' } as const

/** Everything the band reads from state except the session's setting. */
export type BandState = {
  isOn: boolean
  layout: UsageMeterLayout
  reading: UsageMeterReading | null
}

/** Reads the band's state. Made while the band draws, it subscribes the drawing to every value, `pulse` included. */
export async function readBandState($: EngineInterface): Promise<BandState> {
  const shared = await read($, sharedAtom)
  const reading = await read($, readingAtom)

  await read($, pulseAtom)

  return { isOn: shared.isOn.value, layout: shared.layout.value, reading }
}

export async function readShared($: EngineInterface): Promise<Shared> {
  return read($, sharedAtom)
}

/** Changes the shared settings from those held, in one write. `change` is pure: it may run again. */
export async function changeShared($: EngineInterface, change: (held: Shared) => Shared): Promise<Shared> {
  return update($, sharedAtom, change)
}

/** A session's held setting, or null while it has been neither loaded nor chosen. */
export async function readAuto($: EngineInterface, sessionId: string): Promise<HeldAuto | null> {
  return read($, atom({ ...autoRef, id: sessionId }, null, { shape: SHAPE }))
}

/**
 * Changes a session's setting from the one held, in one write, and resolves what was written. `change` is pure: it
 * may run again.
 */
export async function changeAuto<T extends HeldAuto | null>(
  $: EngineInterface,
  sessionId: string,
  change: (held: HeldAuto | null) => T,
): Promise<T> {
  // The engine's type for the written value is the atom's, which `T` narrows: `change` is what the engine writes.
  return (await update($, atom({ ...autoRef, id: sessionId }, null, { shape: SHAPE }), change)) as T
}

export async function readReading($: EngineInterface): Promise<UsageMeterReading | null> {
  return read($, readingAtom)
}

/** Changes the reading from the one held; `change` is given null while there is none. */
export async function changeReading(
  $: EngineInterface,
  change: (held: UsageMeterReading | null) => UsageMeterReading | null,
): Promise<void> {
  await update($, readingAtom, change)
}

/** Redraws the band, for a change no other value carries: the clock, the context figure, a session ID change. */
export async function pulse($: EngineInterface): Promise<void> {
  await update($, pulseAtom, count => count + 1)
}
