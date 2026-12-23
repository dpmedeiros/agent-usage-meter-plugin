import type { EngineInterface, Register } from 'claude-code'

import { answerCommand } from './answer'
import { afterTurn, stopAttempts } from './auto-attempts'
import { drawBand } from './band'
import type { Actions } from './band'
import { loadBandView } from './band-data'
import type { BandView } from './band-data'
import { pressCompact, redrawAfterCompaction } from './compact-request'
import { toggleAuto, toggleLayout } from './controls'
import { COMMAND_NAME, endSession, start } from './lifecycle'
import { recordMeasurement } from './measure'
import { createMod } from './mod'
import type { Mod } from './mod'
import { detached, quietly } from './quiet'
import { pulse } from './state'

/** What each button of the band does. None of them rejects. */
function actionsOf($: EngineInterface, mod: Mod, view: BandView): Actions {
  return {
    compact: () => pressCompact($),
    auto: () => quietly(() => toggleAuto($, mod, view.isAutoOn)),
    layout: () => quietly(() => toggleLayout($, mod)),
  }
}

export const register: Register = (on, options) => {
  const mod = createMod(options)

  on('session.start', async ($, e, next) => {
    await quietly(() => start($, mod))

    return next(e)
  })

  on('session.end', (_, e, next) => {
    endSession(mod, e.reason)

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await quietly(() => recordMeasurement($, mod, e.rateLimits))

    return next(e)
  })

  // The engine drops its context figure only after every hook of the compaction has returned.
  on('session.compact', async ($, e, next) => {
    try {
      return await next(e)
    } finally {
      redrawAfterCompaction($)
    }
  })

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) {
      stopAttempts(mod.cycle)
      detached(() => pulse($))
    }

    return next(e)
  })

  // The compaction does not start until the turn has completed, and the hook does not wait for it.
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)

    afterTurn($, mod, e)

    return result
  })

  on('command.run', { command: COMMAND_NAME }, ($, e) => answerCommand($, mod, e.args))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }

    try {
      const view = await loadBandView($, mod)

      if (view === undefined) {
        return next(e)
      }

      const surroundings = { ui: $.ui.resolve(e), isTerminal: e.surface === 'terminal', columns: e.props.bodyColumns }

      return drawBand(surroundings, view, actionsOf($, mod, view))
    } catch {
      return next(e)
    }
  })
}
