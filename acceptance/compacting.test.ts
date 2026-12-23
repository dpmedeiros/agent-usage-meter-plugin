// Acceptance: P1-P6 with R6, R9-R11 and R19. Times are the moments at which the mod's `$.session.compact()` reached the
// engine.
import { expect, test } from 'claude-code/testing'

import {
  HOUR,
  MINUTE,
  SECOND,
  SESSION_A,
  SESSION_B,
  START,
  SURFACES,
  ask,
  createDisk,
  finishesAtOnce,
  labelOf,
  measure,
  mountBand,
  openRig,
  press,
  runTurn,
  startTurn,
  switchSession,
  turnAutoOn,
  turnEnd,
  turnEndFor,
} from './kit'
import type { Surface } from './kit'

const WAIT_TOAST = 'Wait for the turn to finish, then press Compact.'
const SKIP_REASON = 'Nothing to compact yet'
const SKIP_TOAST = `Compact skipped: ${SKIP_REASON}`
const FIVE_ATTEMPTS = [0, 1, 2, 3, 4].map(second => START + second * SECOND)

function defineCompactButtonTests(surface: Surface): void {
  test(`on ${surface}: Compact returns while the compaction is still running`, async ($, on) => {
    const rig = await openRig({ $, on })
    rig.compact = { kind: 'takes', ms: MINUTE }
    const band = await mountBand(rig, surface)

    const pressed = press(band, 'compact')
    const isFinished = await finishesAtOnce(rig, pressed)

    expect(rig.compactTimes, 'one compaction was asked for').toHaveLength(1)
    expect(isFinished, 'the press returned before the compaction ended').toBe(true)
    await rig.clock.advance(MINUTE)
    await pressed
    expect(rig.toasts, 'a compaction that runs needs no toast').toEqual([])
    await band.unmount()
  })

  test(`on ${surface}: Compact during a turn asks the person to wait`, async ($, on) => {
    const rig = await openRig({ $, on })
    rig.compact = { kind: 'refuses' }
    const band = await mountBand(rig, surface)
    await startTurn(rig)

    await press(band, 'compact')
    await rig.clock.advance(10 * SECOND)

    expect(rig.toasts).toEqual([WAIT_TOAST])
    await band.unmount()
  })

  test(`on ${surface}: Compact refused with no turn running gives the same toast`, async ($, on) => {
    const rig = await openRig({ $, on })
    rig.compact = { kind: 'refuses' }
    const band = await mountBand(rig, surface)

    await press(band, 'compact')
    await rig.clock.advance(10 * SECOND)

    expect(rig.compactTimes, 'a press is not tried again').toHaveLength(1)
    expect(rig.toasts).toEqual([WAIT_TOAST])
    await band.unmount()
  })

  test(`on ${surface}: Compact reports why the engine skipped it`, async ($, on) => {
    const rig = await openRig({ $, on })
    rig.compact = { kind: 'skips', reason: SKIP_REASON }
    const band = await mountBand(rig, surface)

    await press(band, 'compact')

    expect(rig.compactTimes).toHaveLength(1)
    expect(rig.toasts).toEqual([SKIP_TOAST])
    await band.unmount()
  })
}

for (const surface of SURFACES) {
  defineCompactButtonTests(surface)
}

test('automatic compaction is off until the auto button turns it on, and off again after', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)
  expect(await labelOf(band, 'auto')).toBe('Auto off')
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'off by default').toHaveLength(0)

  await press(band, 'auto')
  await rig.clock.advance(MINUTE)
  expect(rig.compactTimes, 'turning it on does not compact').toHaveLength(0)
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'on').toHaveLength(1)

  await press(band, 'auto')
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'off again').toHaveLength(1)
  await band.unmount()
})

test('a turn compacts at the threshold and not one point below it', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 45)

  await runTurn(rig, 44)
  expect(rig.compactTimes, 'at 44%').toHaveLength(0)

  await runTurn(rig, 45)
  expect(rig.compactTimes, 'at 45%').toHaveLength(1)
})

test('the figure at the end of the turn decides, though it has not been measured yet', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  await measure(rig, { contextPercent: 10 })
  const turnId = await startTurn(rig)

  rig.contextPercent = 30
  await $.turn.complete(turnEnd(turnId))
  await rig.clock.settle()

  expect(rig.compactTimes).toHaveLength(1)
})

test("a subagent's completion never compacts", async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  await measure(rig, { contextPercent: 80 })

  await $.turn.complete(turnEnd('agent-turn', 'agent-1'))
  await rig.clock.advance(10 * SECOND)
  expect(rig.compactTimes, 'after the subagent').toHaveLength(0)

  await runTurn(rig, 80)
  expect(rig.compactTimes, 'after the main conversation').toHaveLength(1)
})

for (const reason of ['aborted', 'error', 'refusal'] as const) {
  test(`a turn that ends with "${reason}" does not compact, and the next answered one does`, async ($, on) => {
    const rig = await openRig({ $, on })
    await turnAutoOn(rig, 30)
    const turnId = await startTurn(rig)
    await measure(rig, { contextPercent: 80 })

    await $.turn.complete(turnEndFor(turnId, reason))
    await rig.clock.advance(MINUTE)
    expect(rig.compactTimes, `after "${reason}"`).toHaveLength(0)

    await runTurn(rig, 80)
    expect(rig.compactTimes, 'after an answer').toHaveLength(1)
  })
}

test('a turn completes while its automatic compaction is still running', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  await measure(rig, { contextPercent: 80 })
  const turnId = await startTurn(rig)
  rig.compact = { kind: 'takes', ms: MINUTE }

  const completed = $.turn.complete(turnEnd(turnId))
  const isFinished = await finishesAtOnce(rig, completed)

  expect(rig.compactTimes, 'a compaction was asked for').toHaveLength(1)
  expect(isFinished, 'the turn completed before the compaction ended').toBe(true)
  await rig.clock.advance(MINUTE)
  await completed
})

test('a refused compaction is tried again each second, five times in all', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  rig.compact = { kind: 'refuses' }

  await runTurn(rig, 80)
  expect(rig.compactTimes, 'the first attempt').toEqual(FIVE_ATTEMPTS.slice(0, 1))
  await rig.clock.advance(SECOND - 1)
  expect(rig.compactTimes, 'none before a second is up').toHaveLength(1)
  await rig.clock.advance(MINUTE)

  expect(rig.compactTimes).toEqual(FIVE_ATTEMPTS)
})

test('after five refusals nothing more happens, without a toast, until the next turn completes', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  rig.compact = { kind: 'refuses' }
  await runTurn(rig, 80)
  await rig.clock.advance(HOUR)
  expect(rig.compactTimes, 'five attempts').toEqual(FIVE_ATTEMPTS)
  expect(rig.toasts, 'no toast').toEqual([])

  rig.compact = { kind: 'compacts' }
  await runTurn(rig, 80)

  expect(rig.compactTimes.slice(5), 'the next turn compacts at once').toEqual([START + HOUR])
})

test("a subagent's turn neither stops the attempts nor adds to them", async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  rig.compact = { kind: 'refuses' }
  await runTurn(rig, 80)
  await rig.clock.advance(SECOND / 2)

  await $.turn.start({ text: 'Look for callers', turnId: 'agent-turn', agentId: 'agent-1' })
  await rig.clock.advance(SECOND)
  await $.turn.complete(turnEnd('agent-turn', 'agent-1'))
  await rig.clock.advance(MINUTE)

  expect(rig.compactTimes).toEqual(FIVE_ATTEMPTS)
})

test('trying stops once the engine accepts', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  rig.compact = { kind: 'refuses' }
  await runTurn(rig, 80)
  await rig.clock.advance(SECOND)

  rig.compact = { kind: 'compacts' }
  await rig.clock.advance(MINUTE)

  expect(rig.compactTimes).toEqual(FIVE_ATTEMPTS.slice(0, 3))
})

test('a new turn ends the attempts of the last one, and starts its own when it completes', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  rig.compact = { kind: 'refuses' }
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'the first attempt').toHaveLength(1)

  const turnId = await startTurn(rig)
  await rig.clock.advance(10 * SECOND)
  expect(rig.compactTimes, 'none during the new turn').toHaveLength(1)

  await $.turn.complete(turnEnd(turnId))
  await rig.clock.advance(MINUTE)
  expect(rig.compactTimes.slice(1), 'five for the new turn').toEqual(FIVE_ATTEMPTS.map(time => time + 10 * SECOND))
})

test('turning automatic compaction off ends the attempts, and turning it on does not resume them', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)
  await turnAutoOn(rig, 30)
  rig.compact = { kind: 'refuses' }
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'the first attempt').toHaveLength(1)

  await press(band, 'auto')
  expect(await labelOf(band, 'auto')).toBe('Auto off')
  await rig.clock.advance(SECOND / 2)
  await press(band, 'auto')
  await rig.clock.advance(MINUTE)

  expect(rig.compactTimes).toHaveLength(1)
  await band.unmount()
})

test('a second automatic compaction waits for the first to end and another turn to complete', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  rig.compact = { kind: 'takes', ms: HOUR }

  await runTurn(rig, 80)
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'one while the first is running').toHaveLength(1)

  await rig.clock.advance(HOUR)
  expect(rig.compactTimes, 'none by itself once it ends').toHaveLength(1)
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'the next turn compacts').toHaveLength(2)
  await rig.clock.advance(HOUR)
})

test('a skipped automatic compaction is reported and not tried again until the next turn completes', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  rig.compact = { kind: 'skips', reason: SKIP_REASON }

  await runTurn(rig, 80)
  await rig.clock.advance(MINUTE)
  expect(rig.compactTimes, 'no second attempt').toHaveLength(1)
  expect(rig.toasts).toEqual([SKIP_TOAST])

  await runTurn(rig, 80)
  expect(rig.compactTimes, 'the next turn tries').toHaveLength(2)
})

// A restart is a new test over the same disk, so these three run in order.
const disk = createDisk()

test('one session turns automatic compaction on', async ($, on) => {
  const rig = await openRig({ $, on, disk, sessionId: SESSION_A })
  const band = await mountBand(rig)

  await turnAutoOn(rig, 45)

  expect(await labelOf(band, 'auto')).toBe('Auto 45%')
  await band.unmount()
})

test('another session over the same store has it off', async ($, on) => {
  const rig = await openRig({ $, on, disk, sessionId: SESSION_B })
  const band = await mountBand(rig)

  expect(await labelOf(band, 'auto')).toBe('Auto off')
  await runTurn(rig, 80)
  expect(rig.compactTimes).toHaveLength(0)
  await band.unmount()
})

test('the first session has its own setting back after a restart', async ($, on) => {
  const rig = await openRig({ $, on, disk, sessionId: SESSION_A })
  const band = await mountBand(rig)

  expect(await labelOf(band, 'auto')).toBe('Auto 45%')
  await runTurn(rig, 44)
  expect(rig.compactTimes, 'below its threshold').toHaveLength(0)
  await runTurn(rig, 45)
  expect(rig.compactTimes, 'at its threshold').toHaveLength(1)
  await band.unmount()
})

test('the setting follows the session ID through /clear and /resume in one process', async ($, on) => {
  const rig = await openRig({ $, on, sessionId: SESSION_A })
  await turnAutoOn(rig, 30)

  await switchSession(rig, 'clear', SESSION_B)
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'off in the session /clear starts').toHaveLength(0)

  await switchSession(rig, 'resume', SESSION_A)
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'on in the resumed session').toHaveLength(1)
})

test('without the option the threshold is 30%', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)

  await press(band, 'auto')

  expect(await labelOf(band, 'auto')).toBe('Auto 30%')
  await runTurn(rig, 29)
  expect(rig.compactTimes, 'at 29%').toHaveLength(0)
  await runTurn(rig, 30)
  expect(rig.compactTimes, 'at 30%').toHaveLength(1)
  await band.unmount()
})

for (const percent of [15, 60, 99]) {
  test(`the option sets the threshold to ${percent}%`, { options: { autoCompactPercent: percent } }, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig)

    await press(band, 'auto')

    expect(await labelOf(band, 'auto')).toBe(`Auto ${percent}%`)
    await runTurn(rig, percent - 1)
    expect(rig.compactTimes, 'one point below').toHaveLength(0)
    await runTurn(rig, percent)
    expect(rig.compactTimes, 'at the threshold').toHaveLength(1)
    await band.unmount()
  })
}

// The engine refuses to load the mod with a value that is out of range or not a number, so those cannot be tried here.
test('an option that is not a whole number gives 30%', { options: { autoCompactPercent: 45.5 } }, async ($, on) => {
  const rig = await openRig({ $, on })

  expect(await ask(rig, 'auto on')).toBe('Automatic compaction is on at 30%.')
})

test('a threshold set in the session wins over the option', { options: { autoCompactPercent: 60 } }, async ($, on) => {
  const rig = await openRig({ $, on })

  await turnAutoOn(rig, 45)
  expect(await ask(rig, 'auto off')).toBe('Automatic compaction is off.')

  expect(await ask(rig, 'auto on')).toBe('Automatic compaction is on at 45%.')
  await runTurn(rig, 45)
  expect(rig.compactTimes).toHaveLength(1)
})
