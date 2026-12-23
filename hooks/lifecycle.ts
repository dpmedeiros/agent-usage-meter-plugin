import type { EngineInterface } from 'claude-code'

import { stopAttempts } from './auto-compact'
import { loadSavedReading, syncShared, tick } from './controls'
import { recordFigures } from './measure'
import type { Mod } from './mod'
import { detached, quietly } from './quiet'
import { currentSessionId } from './session'
import { keepAuto } from './store'

export const COMMAND_NAME = 'usage-meter'
const TICK_MS = 60_000

/** Ends what the session had in hand. Only an unload stops the clock: `/clear` and `/resume` go on in this process. */
export function endSession(mod: Mod, reason: string): void {
  try {
    stopAttempts(mod.cycle)

    if (reason === 'unload') {
      mod.ticker?.cancel()
    }
  } catch {
    // Nothing to do: ending the session goes on whether or not the mod could tidy up.
  }
}

/**
 * Registers the command, loads what the band shows from the store and the engine, and starts the clock that keeps its
 * times fresh (B6). A hot reload runs this again, so it starts the clock over. Each step is independent of the rest.
 */
export async function start($: EngineInterface, mod: Mod): Promise<void> {
  await quietly(() => registerCommand($))
  await quietly(() => syncShared($, mod))
  await quietly(() => loadSavedReading($))
  await quietly(async () => recordFigures($, await $.session.usage(), { isRateLimits: false, isContext: true }))
  await quietly(async () => keepAuto($, await currentSessionId($), await $.clock.now()))

  mod.ticker?.cancel()
  mod.ticker = $.clock.every(TICK_MS, () => detached(() => tick($, mod)))
}

async function registerCommand($: EngineInterface): Promise<void> {
  await $.command.register({
    name: COMMAND_NAME,
    description: 'Show or hide the usage band, or set automatic compaction for this session.',
    argumentHint: '[on|off|status|auto on|auto off|auto <15-99>]',
  })
}
