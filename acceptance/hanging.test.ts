// Acceptance: C3, R16-R17 and R21 when the store never answers. The session goes on, `off` applies, and what the person
// chose meanwhile wins over what the store says later.
import { expect, test } from 'claude-code/testing'

import {
  MINUTE,
  SECOND,
  SURFACES,
  ask,
  beginRig,
  chooseAutoOff,
  during,
  expectBandAbsent,
  expectBandPresent,
  finishesAtOnce,
  finishesWithin,
  labelOf,
  leaveRunning,
  letTheModReread,
  measure,
  mountBand,
  openRig,
  press,
  releaseStore,
  replaceStore,
  runTurn,
  startTurn,
  turnAutoOn,
  turnEnd,
} from './kit'
import type { Band, Rig } from './kit'

/** The longest that a start or a first drawing may wait for the store. A prompt and a turn may not wait at all. */
const PATIENCE = SECOND

function hangStore(rig: Rig): void {
  rig.isReadHung = true
  rig.isWriteHung = true
}

test('a session starts, and its prompts and turns run, over a store that hangs', async ($, on) => {
  const { rig, started } = beginRig({ $, on, isStoreHung: true })
  expect(await finishesWithin(rig, PATIENCE, started), 'session.start').toBe(true)
  rig.contextPercent = 80

  const submitted = $.prompt.submit({ text: 'Rename the helper', wait: false, origin: { kind: 'composer' } })
  expect(await finishesAtOnce(rig, submitted), 'prompt.submit').toBe(true)
  const turnStarted = $.turn.start({ text: 'Rename the helper', turnId: 'turn-1' })
  expect(await finishesAtOnce(rig, turnStarted), 'turn.start').toBe(true)
  const context = { window: 200_000, percent: 80 }
  const measured = $.session.measure({ context, rateLimits: [], changed: ['context'] })
  expect(await finishesAtOnce(rig, measured), 'session.measure').toBe(true)
  const completed = $.turn.complete(turnEnd('turn-1'))
  expect(await finishesAtOnce(rig, completed), 'turn.complete').toBe(true)

  expect([rig.submits.length, rig.starts.length, rig.completes.length], 'each reached the engine').toEqual([1, 1, 1])
})

for (const surface of SURFACES) {
  test(`on ${surface}: the band is drawn over a store that hangs`, async ($, on) => {
    const { rig, started } = beginRig({ $, on, isStoreHung: true })
    await during(rig, PATIENCE, started)

    const band = await during(rig, PATIENCE, mountBand(rig, surface))

    await expectBandPresent(band)
    await band.unmount()
  })
}

test('a turn completes at once with automatic compaction on, over a store that hangs', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  await measure(rig, { contextPercent: 80 })
  hangStore(rig)
  const turnId = await startTurn(rig)

  expect(await finishesAtOnce(rig, $.turn.complete(turnEnd(turnId)))).toBe(true)
})

const HANGS = [
  { name: 'reads and writes hang', hang: hangStore },
  {
    name: 'only reads hang',
    hang: (rig: Rig) => {
      rig.isReadHung = true
    },
  },
  {
    name: 'only writes hang',
    hang: (rig: Rig) => {
      rig.isWriteHung = true
    },
  },
]

for (const { name, hang } of HANGS) {
  test(`off hides the band and stops the attempts while ${name}`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig)
    await turnAutoOn(rig, 30)
    rig.compact = { kind: 'refuses' }
    await runTurn(rig, 80)
    expect(rig.compactTimes, 'the first attempt').toHaveLength(1)
    hang(rig)

    const answer = ask(rig, 'off')
    leaveRunning(answer)
    expect(await finishesAtOnce(rig, answer), 'off answers at once').toBe(true)
    await rig.clock.advance(MINUTE)

    await during(rig, PATIENCE, expectBandAbsent(band))
    expect(rig.compactTimes, 'no attempt after it').toHaveLength(1)
    await runTurn(rig, 80)
    await rig.clock.advance(MINUTE)
    expect(rig.compactTimes, 'nor after the next turn').toHaveLength(1)
    await band.unmount()
  })
}

type Choice = {
  name: string
  prepare: (rig: Rig, band: Band) => Promise<unknown>
  choose: (rig: Rig, band: Band) => Promise<unknown>
  expectChosen: (band: Band) => Promise<void>
}

const CHOICES: Choice[] = [
  { name: 'off', prepare: rig => ask(rig, 'on'), choose: rig => ask(rig, 'off'), expectChosen: expectBandAbsent },
  { name: 'on', prepare: rig => ask(rig, 'off'), choose: rig => ask(rig, 'on'), expectChosen: expectBandPresent },
  {
    name: 'the layout',
    prepare: async () => undefined,
    choose: (_, band) => press(band, 'layout'),
    expectChosen: async band => expect(await labelOf(band, 'layout')).toBe('Collapse'),
  },
  {
    name: 'auto off',
    prepare: rig => turnAutoOn(rig, 45),
    choose: rig => ask(rig, 'auto off'),
    expectChosen: async band => expect(await labelOf(band, 'auto')).toBe('Auto off'),
  },
  {
    name: 'the auto button',
    prepare: rig => turnAutoOn(rig, 45),
    choose: (_, band) => press(band, 'auto'),
    expectChosen: async band => expect(await labelOf(band, 'auto')).toBe('Auto off'),
  },
]

const RECOVERIES = [
  { name: 'works again and forgets what it was asked', recover: async (rig: Rig) => replaceStore(rig) },
  { name: 'answers late with what stood when it was asked', recover: releaseStore },
]

for (const { name, prepare, choose, expectChosen } of CHOICES) {
  for (const { name: recoveryName, recover } of RECOVERIES) {
    test(`${name}, chosen while the store hangs, holds when the store ${recoveryName}`, async ($, on) => {
      const rig = await openRig({ $, on })
      const band = await mountBand(rig)
      await chooseAutoOff(rig)
      await prepare(rig, band)
      rig.readsAsOf = 'ask'
      hangStore(rig)
      // A refresh is due in this time, so one read is already waiting when the choice is made.
      await rig.clock.advance(MINUTE)

      leaveRunning(choose(rig, band))
      await rig.clock.advance(MINUTE)
      await during(rig, PATIENCE, expectChosen(band))
      await recover(rig)
      await during(rig, PATIENCE, expectChosen(band))
      await letTheModReread(rig)

      await expectChosen(band)
      await band.unmount()
    })
  }
}
