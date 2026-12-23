import type { EngineInterface } from 'claude-code'

import type { UsageMeterLayout } from '../types'
import { bandModel } from './band-model'
import type { BandModel } from './band-model'
import type { Mod } from './mod'
import { readAuto, readBandState } from './state'
import { currentSessionId } from './store'

/** What the band draws: the model, the layout and the label of the `auto` button. */
export type BandView = { model: BandModel; layout: UsageMeterLayout; autoLabel: string }

/**
 * Reads what the band draws from. The reads of state subscribe the drawing, so a change to any of them redraws it,
 * and so does `pulse`, which stands for the clock, the context figure and a change of session ID. The context figure
 * and the session's setting are read as they are now, from the engine and the session now running, so that nothing
 * the band shows can belong to a session that has ended. No read waits for the store. Undefined while the mod is off.
 */
export async function loadBandView($: EngineInterface, mod: Mod): Promise<BandView | undefined> {
  const { isOn, layout, reading } = await readBandState($)

  if (!isOn) {
    return undefined
  }

  const now = await $.clock.now()
  const contextPercent = await currentContextPercent($)
  const autoLabel = await autoLabelOf($, mod)

  return { model: bandModel(reading, contextPercent, now), layout, autoLabel }
}

/** The label of the `auto` button: `Auto off` until the session's setting has been loaded or chosen. */
async function autoLabelOf($: EngineInterface, mod: Mod): Promise<string> {
  const sessionId = await currentSessionId($)
  const auto = sessionId === undefined ? null : await readAuto($, sessionId)

  return auto?.isOn === true ? `Auto ${auto.percent ?? mod.defaultPercent}%` : 'Auto off'
}

/** The engine's context figure, or null when it has none or cannot say. */
async function currentContextPercent($: EngineInterface): Promise<number | null> {
  try {
    return (await $.session.usage()).context.percent ?? null
  } catch {
    return null
  }
}
