import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { UsageMeterLayout, UsageMeterReading } from '../types'

// What the band reads, held by the engine so that a hot reload keeps it. The contract is types/index.d.ts. The engine
// lists the values a module reads and writes by scanning it, so every read and write of these atoms is in this file.
const layoutAtom = atom({ plugin: 'usage-meter', key: 'layout' } as const, 'collapsed')
const isOnAtom = atom({ plugin: 'usage-meter', key: 'isOn' } as const, true)
const readingAtom = atom({ plugin: 'usage-meter', key: 'reading' } as const, null)
const contextAtom = atom({ plugin: 'usage-meter', key: 'contextPercent' } as const, null)
const pulseAtom = atom({ plugin: 'usage-meter', key: 'pulse' } as const, 0)

/** Everything the band reads from state. */
export type BandState = {
  isOn: boolean
  layout: UsageMeterLayout
  reading: UsageMeterReading | null
  contextPercent: number | null
}

/** Reads the band's state. Made while the band draws, it subscribes the drawing to every value, `pulse` included. */
export async function readBandState($: EngineInterface): Promise<BandState> {
  const isOn = await read($, isOnAtom)
  const layout = await read($, layoutAtom)
  const reading = await read($, readingAtom)
  const contextPercent = await read($, contextAtom)

  await read($, pulseAtom)

  return { isOn, layout, reading, contextPercent }
}

export async function readIsOn($: EngineInterface): Promise<boolean> {
  return read($, isOnAtom)
}

export async function readLayout($: EngineInterface): Promise<UsageMeterLayout> {
  return read($, layoutAtom)
}

export async function readReading($: EngineInterface): Promise<UsageMeterReading | null> {
  return read($, readingAtom)
}

export async function writeIsOn($: EngineInterface, isOn: boolean): Promise<void> {
  await update($, isOnAtom, () => isOn)
}

export async function writeLayout($: EngineInterface, layout: UsageMeterLayout): Promise<void> {
  await update($, layoutAtom, () => layout)
}

/** Changes the reading from the one held; `change` is given null while there is none. */
export async function changeReading(
  $: EngineInterface,
  change: (held: UsageMeterReading | null) => UsageMeterReading | null,
): Promise<void> {
  await update($, readingAtom, change)
}

export async function writeContextPercent($: EngineInterface, percent: number | null): Promise<void> {
  await update($, contextAtom, () => percent)
}

/** Redraws the band, for a change that no other value carries: the time passing or a session's settings. */
export async function pulse($: EngineInterface): Promise<void> {
  await update($, pulseAtom, count => count + 1)
}
