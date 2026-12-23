// Acceptance: M1-M4, R7 and R8, the exact answers of /usage-meter and what each request changes.
import { expect, test } from 'claude-code/testing'

import {
  MINUTE,
  PLUGIN,
  SESSION_B,
  ask,
  createDisk,
  expectBandAbsent,
  expectBandPresent,
  labelOf,
  mountBand,
  openRig,
  runTurn,
  turnAutoOn,
} from './kit'

const USAGE = 'Usage: /usage-meter [on|off|status|auto on|auto off|auto <15-99>]'
const ON = 'usage-meter is now on.'
const OFF = 'usage-meter is now off.'
const REFUSED = [
  'help',
  'OFF',
  'on off',
  'status now',
  'auto',
  'auto Off',
  'auto 14',
  'auto 100',
  'auto 030',
  'auto +30',
  'auto -20',
  'auto 30.5',
  'auto 30%',
  'auto on 60',
]

test('the command is registered, and answers its status with and without the word', async ($, on) => {
  const rig = await openRig({ $, on })

  expect(rig.commandNames).toEqual([PLUGIN])
  expect(await ask(rig, '')).toBe('usage-meter is on. Automatic compaction is off.')
  expect(await ask(rig, 'status')).toBe('usage-meter is on. Automatic compaction is off.')
})

test('status names what is off and the threshold that is on', async ($, on) => {
  const rig = await openRig({ $, on })
  expect(await ask(rig, 'off')).toBe(OFF)
  expect(await ask(rig, 'auto on')).toBe('Automatic compaction is on at 30%.')

  expect(await ask(rig, 'status')).toBe('usage-meter is off. Automatic compaction is on at 30%.')
})

test('auto answers with the setting it made, and the button shows it', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)

  expect(await ask(rig, 'auto on')).toBe('Automatic compaction is on at 30%.')
  expect(await labelOf(band, 'auto')).toBe('Auto 30%')
  expect(await ask(rig, 'auto 15')).toBe('Automatic compaction is on at 15%.')
  expect(await ask(rig, 'auto 99')).toBe('Automatic compaction is on at 99%.')
  expect(await labelOf(band, 'auto')).toBe('Auto 99%')
  expect(await ask(rig, 'auto off')).toBe('Automatic compaction is off.')
  expect(await labelOf(band, 'auto')).toBe('Auto off')
  await band.unmount()
})

test('white space around and between the words does not matter', async ($, on) => {
  const rig = await openRig({ $, on })

  expect(await ask(rig, '  auto   45 ')).toBe('Automatic compaction is on at 45%.')
  expect(await ask(rig, '   ')).toBe('usage-meter is on. Automatic compaction is on at 45%.')
})

test('auto on by command does not compact by itself', async ($, on) => {
  const rig = await openRig({ $, on })
  await runTurn(rig, 80)

  await turnAutoOn(rig, 30)
  await rig.clock.advance(MINUTE)

  expect(rig.compactTimes).toHaveLength(0)
})

test('auto on returns to the last threshold of the session', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 45)
  await ask(rig, 'auto off')

  expect(await ask(rig, 'auto on')).toBe('Automatic compaction is on at 45%.')
})

test('off stops automatic compaction', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'while on').toHaveLength(1)

  expect(await ask(rig, 'off')).toBe(OFF)
  await runTurn(rig, 80)

  expect(rig.compactTimes, 'none after off').toHaveLength(1)
})

test('off ends the attempts of a refused compaction', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  rig.compact = { kind: 'refuses' }
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'the first attempt').toHaveLength(1)

  expect(await ask(rig, 'off')).toBe(OFF)
  await rig.clock.advance(MINUTE)

  expect(rig.compactTimes).toHaveLength(1)
})

test('off keeps the setting, and on resumes it from the next completed turn', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 45)

  expect(await ask(rig, 'off')).toBe(OFF)
  expect(await ask(rig, 'status')).toBe('usage-meter is off. Automatic compaction is on at 45%.')
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'suspended').toHaveLength(0)

  expect(await ask(rig, 'on')).toBe(ON)
  expect(await ask(rig, 'status')).toBe('usage-meter is on. Automatic compaction is on at 45%.')
  await rig.clock.advance(MINUTE)
  expect(rig.compactTimes, 'on does not compact by itself').toHaveLength(0)
  await runTurn(rig, 45)
  expect(rig.compactTimes, 'the next turn compacts').toHaveLength(1)
})

test('on does not resume the attempts that off ended', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 30)
  rig.compact = { kind: 'refuses' }
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'the first attempt').toHaveLength(1)

  await ask(rig, 'off')
  await ask(rig, 'on')
  await rig.clock.advance(MINUTE)

  expect(rig.compactTimes).toHaveLength(1)
})

test('any other request answers the usage line and changes nothing', async ($, on) => {
  const rig = await openRig({ $, on })
  await turnAutoOn(rig, 45)

  for (const args of REFUSED) {
    expect(await ask(rig, args), `the answer to "${args}"`).toBe(USAGE)
    expect(await ask(rig, 'status'), `the status after "${args}"`).toBe(
      'usage-meter is on. Automatic compaction is on at 45%.',
    )
  }
})

// A restart is a new test over the same disk, so these three run in order.
const disk = createDisk()

test('off hides the band in one session', async ($, on) => {
  const rig = await openRig({ $, on, disk })
  const band = await mountBand(rig)
  await expectBandPresent(band)

  expect(await ask(rig, 'off')).toBe(OFF)

  await expectBandAbsent(band)
  await band.unmount()
})

test('off still holds in another session, where on brings the band back', async ($, on) => {
  const rig = await openRig({ $, on, disk, sessionId: SESSION_B })
  const band = await mountBand(rig)
  await expectBandAbsent(band)

  expect(await ask(rig, 'on')).toBe(ON)

  await expectBandPresent(band)
  await band.unmount()
})

test('on still holds after another restart', async ($, on) => {
  const rig = await openRig({ $, on, disk })
  const band = await mountBand(rig)

  await expectBandPresent(band)
  expect(await ask(rig, 'status')).toBe('usage-meter is on. Automatic compaction is off.')
  await band.unmount()
})
