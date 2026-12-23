import type { EngineInterface } from 'claude-code'

import { stopAttempts } from './auto-attempts'
import { loadSavedReading, syncShared, tick } from './controls'
import type { Mod } from './mod'
import { detached, quietly } from './quiet'
import { currentSessionId, keepAuto } from './store'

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
 * Registers the command, starts the clock that keeps the band fresh (B6), and loads what the store holds. A hot reload
 * runs this again, so it starts the clock over. The store is read apart from the hook, each step on its own, so that
 * a store that hangs holds up nothing: not the session's start, and not the other steps.
 */
export async function start($: EngineInterface, mod: Mod): Promise<void> {
  mod.ticker?.cancel()
  mod.ticker = $.clock.every(TICK_MS, () => detached(() => tick($, mod)))

  await quietly(() => registerCommand($))

  detached(() => syncShared($, mod))
  detached(() => loadSavedReading($))
  detached(async () => keepAuto($, await currentSessionId($), await $.clock.now()))
}

async function registerCommand($: EngineInterface): Promise<void> {
  await $.command.register({
    name: COMMAND_NAME,
    description: 'Show or hide the usage band, or set automatic compaction for this session.',
    argumentHint: '[on|off|status|auto on|auto off|auto <15-99>]',
  })
}
