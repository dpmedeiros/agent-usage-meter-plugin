import type { EngineInterface } from 'claude-code'

import type { Actions } from './band'
import { pressCompact } from './compact'
import { toggleAuto, toggleLayout } from './controls'
import type { Mod } from './mod'
import { quietly } from './quiet'

/** What each button of the band does. None of them rejects. */
export function actionsOf($: EngineInterface, mod: Mod): Actions {
  return {
    compact: () => pressCompact($),
    auto: () => quietly(() => toggleAuto($, mod)),
    layout: () => quietly(() => toggleLayout($, mod)),
  }
}
