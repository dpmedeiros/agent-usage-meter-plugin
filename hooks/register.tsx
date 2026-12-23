import type { Register } from 'claude-code'

import { actionsOf } from './actions'
import { answerCommand } from './answer'
import { afterMainTurn, stopAttempts } from './auto-compact'
import { drawBand } from './band'
import { loadBandView } from './band-data'
import { COMMAND_NAME, endSession, start } from './lifecycle'
import { recordFigures } from './measure'
import { createMod } from './mod'
import { detached, quietly } from './quiet'
import { pulse } from './state'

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
    const moved = { isRateLimits: e.changed.includes('rateLimits'), isContext: e.changed.includes('context') }

    await quietly(() => recordFigures($, e, moved))

    return next(e)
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

    if (e.agentId === undefined) {
      afterMainTurn($, mod)
    }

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

      return drawBand(surroundings, view, actionsOf($, mod))
    } catch {
      return next(e)
    }
  })
}
