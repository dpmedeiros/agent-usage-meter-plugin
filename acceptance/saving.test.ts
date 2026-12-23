// Acceptance: R16-R18. What the person chose holds in this session whatever the store does, and `off` in any session
// reaches the others before their next automatic compaction.
import { expect, test } from 'claude-code/testing'

import {
  HOUR,
  MINUTE,
  SECOND,
  SESSION_A,
  SESSION_B,
  START,
  ask,
  changeFromOutside,
  expand,
  expectBandAbsent,
  expectBandPresent,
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
} from './kit'
import type { Band, Rig, StoreChange } from './kit'

const ON = 'usage-meter is now on.'
const OFF = 'usage-meter is now off.'
const AUTO_OFF = 'Automatic compaction is off.'
/** Longer than the five attempts at a refused compaction take. */
const SLOW = 10 * SECOND

/** Time and engine events that could make the mod read its saved values again. */
async function letTheModReread(rig: Rig): Promise<void> {
  await rig.clock.advance(5 * MINUTE)
  await measure(rig, { contextPercent: 5 })
  await runTurn(rig, 6)
}

test('off that cannot be saved holds, and stops automatic compaction', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)
  await turnAutoOn(rig, 30)
  await ask(rig, 'on')
  rig.isWriteBroken = true

  expect(await ask(rig, 'off')).toBe(OFF)
  await expectBandAbsent(band)
  await letTheModReread(rig)

  await expectBandAbsent(band)
  expect(await ask(rig, 'status')).toBe('usage-meter is off. Automatic compaction is on at 30%.')
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'no turn compacts').toHaveLength(0)
  await band.unmount()
})

test('on that cannot be saved holds, and automatic compaction resumes', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)
  await turnAutoOn(rig, 30)
  await ask(rig, 'off')
  rig.isWriteBroken = true

  expect(await ask(rig, 'on')).toBe(ON)
  await letTheModReread(rig)

  await expectBandPresent(band)
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'the older saved "off" does not stop it').toHaveLength(1)
  await band.unmount()
})

test('a choice that could not be saved gives way to the next one', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)
  await turnAutoOn(rig, 30)
  rig.isWriteBroken = true
  await ask(rig, 'off')
  rig.isWriteBroken = false
  await letTheModReread(rig)
  await expectBandAbsent(band)

  expect(await ask(rig, 'on')).toBe(ON)
  await letTheModReread(rig)

  await expectBandPresent(band)
  await runTurn(rig, 80)
  expect(rig.compactTimes).toHaveLength(1)
  await band.unmount()
})

test('a layout that cannot be saved holds, in either direction', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)
  await expand(band)
  rig.isWriteBroken = true

  await press(band, 'layout')
  await letTheModReread(rig)
  expect(await labelOf(band, 'layout'), 'collapsed over a saved "expanded"').toBe('Expand')

  rig.isWriteBroken = false
  await press(band, 'layout')
  await press(band, 'layout')
  rig.isWriteBroken = true
  await press(band, 'layout')
  await letTheModReread(rig)
  expect(await labelOf(band, 'layout'), 'expanded over a saved "collapsed"').toBe('Collapse')
  await band.unmount()
})

type AutoOff = { name: string; turnOff: (rig: Rig, band: Band) => Promise<void> }

async function commandAutoOff(rig: Rig): Promise<void> {
  expect(await ask(rig, 'auto off')).toBe(AUTO_OFF)
}

async function pressAuto(_: Rig, band: Band): Promise<void> {
  await press(band, 'auto')
}

async function commandOff(rig: Rig): Promise<void> {
  expect(await ask(rig, 'off')).toBe(OFF)
}

const AUTO_OFFS: AutoOff[] = [
  { name: 'auto off', turnOff: commandAutoOff },
  { name: 'the auto button', turnOff: pressAuto },
]

for (const { name, turnOff } of AUTO_OFFS) {
  test(`automatic compaction turned off by ${name} stays off when that cannot be saved`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig)
    await turnAutoOn(rig, 30)
    rig.isWriteBroken = true

    await turnOff(rig, band)
    await letTheModReread(rig)

    expect(await labelOf(band, 'auto')).toBe('Auto off')
    await runTurn(rig, 80)
    expect(rig.compactTimes).toHaveLength(0)
    await band.unmount()
  })
}

test('a threshold that cannot be saved holds for this session and not the next', async ($, on) => {
  const rig = await openRig({ $, on, sessionId: SESSION_A })
  const band = await mountBand(rig)
  await turnAutoOn(rig, 45)
  await ask(rig, 'auto off')
  rig.isWriteBroken = true

  await turnAutoOn(rig, 60)
  await letTheModReread(rig)

  expect(await labelOf(band, 'auto')).toBe('Auto 60%')
  await runTurn(rig, 59)
  expect(rig.compactTimes, 'one point below').toHaveLength(0)
  await runTurn(rig, 60)
  expect(rig.compactTimes, 'at the threshold').toHaveLength(1)

  await switchSession(rig, 'clear', SESSION_B)
  await rig.clock.advance(MINUTE)
  expect(await labelOf(band, 'auto'), 'in the next session').toBe('Auto off')
  await band.unmount()
})

test('automatic compaction whose "off" could not be saved is still off after /clear and /resume', async ($, on) => {
  const rig = await openRig({ $, on, sessionId: SESSION_A })
  await turnAutoOn(rig, 30)
  rig.isWriteBroken = true
  await commandAutoOff(rig)

  await switchSession(rig, 'clear', SESSION_B)
  await letTheModReread(rig)
  await switchSession(rig, 'resume', SESSION_A)
  await runTurn(rig, 80)

  expect(rig.compactTimes).toHaveLength(0)
})

const ALL_OFFS: AutoOff[] = [{ name: 'off', turnOff: commandOff }, ...AUTO_OFFS]

for (const { name, turnOff } of ALL_OFFS) {
  test(`${name} ends the attempts before a slow save finishes`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig)
    await turnAutoOn(rig, 30)
    rig.compact = { kind: 'refuses' }
    await runTurn(rig, 80)
    await rig.clock.advance(SECOND / 2)
    expect(rig.compactTimes, 'the first attempt').toHaveLength(1)
    rig.writeMs = SLOW

    const turnedOff = turnOff(rig, band)
    await rig.clock.advance(MINUTE)
    await turnedOff

    expect(rig.compactTimes, 'no attempt after it').toHaveLength(1)
    await band.unmount()
  })

  test(`${name} ends the attempts when it cannot be saved`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig)
    await turnAutoOn(rig, 30)
    rig.compact = { kind: 'refuses' }
    await runTurn(rig, 80)
    expect(rig.compactTimes, 'the first attempt').toHaveLength(1)
    rig.isWriteBroken = true

    await turnOff(rig, band)
    await rig.clock.advance(MINUTE)

    expect(rig.compactTimes, 'no attempt after it').toHaveLength(1)
    await band.unmount()
  })

  test(`a turn that completes while ${name} is being saved does not compact`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig)
    await turnAutoOn(rig, 30)
    await measure(rig, { contextPercent: 80 })
    const turnId = await startTurn(rig)
    rig.writeMs = SLOW

    const turnedOff = turnOff(rig, band)
    await rig.clock.advance(SECOND)
    const completed = $.turn.complete(turnEnd(turnId))
    await rig.clock.advance(MINUTE)
    await Promise.all([turnedOff, completed])

    expect(rig.compactTimes).toHaveLength(0)
    await band.unmount()
  })
}

// Two sessions cannot run in one test. The first test records what `off` and `on` change in the store, and the tests
// after it make those changes from outside. They therefore run in order and cannot be run singly.
let savedOff: StoreChange[] = []
let savedOn: StoreChange[] = []

test('off and on are saved by the other session', async ($, on) => {
  const rig = await openRig({ $, on, now: START + HOUR, sessionId: SESSION_B })
  const before = rig.storeChanges.length
  await ask(rig, 'off')
  const between = rig.storeChanges.length
  await rig.clock.advance(MINUTE)
  await ask(rig, 'on')

  savedOff = rig.storeChanges.slice(before, between)
  savedOn = rig.storeChanges.slice(between)

  expect(savedOff.length, '"off" changed the store').toBeGreaterThan(0)
  expect(savedOn.length, '"on" changed the store').toBeGreaterThan(0)
})

test('off in another session stops the turn that completes right after it', async ($, on) => {
  const rig = await openRig({ $, on, sessionId: SESSION_A })
  await turnAutoOn(rig, 30)
  await measure(rig, { contextPercent: 80 })
  const turnId = await startTurn(rig)

  changeFromOutside(rig, savedOff)
  await $.turn.complete(turnEnd(turnId))
  await rig.clock.advance(10 * SECOND)

  expect(savedOff.length, 'the other session was recorded').toBeGreaterThan(0)
  expect(rig.compactTimes).toHaveLength(0)
})

test('off in another session stops the attempts at a refused compaction', async ($, on) => {
  const rig = await openRig({ $, on, sessionId: SESSION_A })
  await turnAutoOn(rig, 30)
  rig.compact = { kind: 'refuses' }
  await runTurn(rig, 80)
  await rig.clock.advance(SECOND)
  expect(rig.compactTimes, 'before off').toHaveLength(2)

  changeFromOutside(rig, savedOff)
  await rig.clock.advance(10 * SECOND)

  expect(savedOff.length, 'the other session was recorded').toBeGreaterThan(0)
  expect(rig.compactTimes, 'after off').toHaveLength(2)
})

test('on in another session lets a later turn compact again', async ($, on) => {
  const rig = await openRig({ $, on, sessionId: SESSION_A })
  await turnAutoOn(rig, 30)
  changeFromOutside(rig, savedOff)
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'while off').toHaveLength(0)

  changeFromOutside(rig, savedOn)
  await rig.clock.advance(MINUTE)
  await runTurn(rig, 80)

  expect(rig.compactTimes, 'once on').toHaveLength(1)
})

test('when the saved value cannot be read, a session that is on compacts', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  rig.isReadBroken = true

  await runTurn(rig, 80)

  expect(rig.compactTimes).toHaveLength(1)
})

test('when the saved value cannot be read, a session that is off does not compact', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  await ask(rig, 'off')
  rig.isReadBroken = true

  await runTurn(rig, 80)
  await rig.clock.advance(MINUTE)

  expect(rig.compactTimes).toHaveLength(0)
})

test('off during a slow check of the saved value stops the request', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  await measure(rig, { contextPercent: 80 })
  const turnId = await startTurn(rig)
  rig.readMs = SLOW

  const completed = $.turn.complete(turnEnd(turnId))
  await rig.clock.advance(SECOND)
  const answered = ask(rig, 'off')
  await rig.clock.advance(MINUTE)

  expect(await answered).toBe(OFF)
  await completed
  expect(rig.compactTimes).toHaveLength(0)
})

test('a turn that starts during a slow check of the saved value stops the request', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  await measure(rig, { contextPercent: 80 })
  const turnId = await startTurn(rig)
  rig.readMs = SLOW

  const completed = $.turn.complete(turnEnd(turnId))
  await rig.clock.advance(SECOND)
  const started = $.turn.start({ text: 'Rename the helper', turnId: 'next-turn' })
  await rig.clock.advance(MINUTE)
  await Promise.all([completed, started])

  expect(rig.compactTimes).toHaveLength(0)
})
