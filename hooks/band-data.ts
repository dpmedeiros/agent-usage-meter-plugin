import type { EngineInterface } from 'claude-code'

import type { UsageMeterLayout } from '../types'
import { bandModel } from './band-model'
import type { BandModel } from './band-model'
import type { Mod } from './mod'
import { currentSessionId } from './session'
import { readBandState } from './state'
import { loadAuto } from './store'

/** What the band draws: the model, the layout and the label of the `auto` button. */
export type BandView = { model: BandModel; layout: UsageMeterLayout; autoLabel: string }

/**
 * Reads what the band draws from. The reads of state subscribe the drawing, so a change to any of them redraws it,
 * and so does `pulse`, which stands for the clock and for settings kept in the store. Undefined while the mod is off.
 */
export async function loadBandView($: EngineInterface, mod: Mod): Promise<BandView | undefined> {
  const { isOn, layout, reading, contextPercent } = await readBandState($)

  if (!isOn) {
    return undefined
  }

  const now = await $.clock.now()
  const auto = await loadAuto($, mod.memory, await currentSessionId($))
  const autoLabel = auto.isOn ? `Auto ${auto.percent ?? mod.defaultPercent}%` : 'Auto off'

  return { model: bandModel(reading, contextPercent, now), layout, autoLabel }
}
