// Acceptance: R14 and R15. The band shows figures as fresh as the engine's latest measurement, and the context and
// automatic compaction setting of the session that is current.
import { expect, test } from 'claude-code/testing'

import {
  HOUR,
  MINUTE,
  SECOND,
  SESSION_A,
  SESSION_B,
  START,
  SURFACES,
  createDisk,
  expand,
  expectHides,
  expectShows,
  labelOf,
  limit,
  measure,
  mountBand,
  openRig,
  press,
  runTurn,
  switchSession,
  turnAutoOn,
} from './kit'
import type { Surface } from './kit'

/** 25% used one hour into the five-hour window: at that rate it runs out four hours in. */
const EARLY = { percentUsed: 25, resetsIn: 4 * HOUR }
const LATER = 3 * HOUR + 10 * MINUTE

function defineUnmovedFigureTests(surface: Surface): void {
  const disk = createDisk()

  test(`on ${surface}: a measurement that repeats a limit forecasts from its own time`, async ($, on) => {
    const rig = await openRig({ $, on, disk })
    const band = await mountBand(rig, surface)
    await measure(rig, { limits: [limit(rig, 'five_hour', EARLY)], contextPercent: 10 })
    await expectShows(band, '5h 25% (4h 0m)', 'runs out in 3h 0m')
    await rig.clock.advance(LATER)

    await runTurn(rig, 11)

    await expectShows(band, '5h 25% (50m)')
    await expectHides(band, 'may have run out', 'runs out in')
    await expand(band)
    await expectShows(band, 'on pace for 30%')
    await band.unmount()
  })

  test(`on ${surface}: a restart gives the age of the measurement that repeated the limit`, async ($, on) => {
    const rig = await openRig({ $, on, disk, now: START + LATER + 5 * MINUTE, sessionId: SESSION_B })
    const band = await mountBand(rig, surface)

    await expectShows(band, '25%', 'on pace for 30%', 'as of 5m ago')
    await band.unmount()
  })
}

function defineSessionChangeTests(surface: Surface): void {
  test(`on ${surface}: within a minute of /clear the context figure is that of the new session`, async ($, on) => {
    const rig = await openRig({ $, on, sessionId: SESSION_A })
    const band = await mountBand(rig, surface)
    await measure(rig, { contextPercent: 37 })
    await expectShows(band, 'Context 37%')

    await switchSession(rig, 'clear', SESSION_B)
    await rig.clock.advance(MINUTE)

    await expectShows(band, 'Context —')
    await expectHides(band, 'Context 37%')
    await band.unmount()
  })

  test(`on ${surface}: within a minute of /resume the context figure is that of the resumed session`, async ($, on) => {
    const rig = await openRig({ $, on, sessionId: SESSION_A })
    const band = await mountBand(rig, surface)
    await switchSession(rig, 'clear', SESSION_B)
    await measure(rig, { contextPercent: 37 })
    await rig.clock.advance(MINUTE)

    await switchSession(rig, 'resume', SESSION_A)
    rig.contextPercent = 62
    await rig.clock.advance(MINUTE)

    await expectShows(band, 'Context 62%')
    await band.unmount()
  })
}

function defineCompactionTests(surface: Surface): void {
  test(`on ${surface}: the context figure goes at once when the Compact button's compaction ends`, async ($, on) => {
    const rig = await openRig({ $, on })
    rig.compact = { kind: 'takes', ms: 10 * SECOND }
    rig.contextAfterCompact = 'none'
    const band = await mountBand(rig, surface)
    await measure(rig, { contextPercent: 80 })

    await press(band, 'compact')
    await expectShows(band, 'Context 80%')
    await rig.clock.advance(10 * SECOND)

    await expectShows(band, 'Context —')
    await band.unmount()
  })
}

for (const surface of SURFACES) {
  defineUnmovedFigureTests(surface)
  defineSessionChangeTests(surface)
  defineCompactionTests(surface)
}

test('within a minute of /clear and /resume the auto button shows the setting of the session', async ($, on) => {
  const rig = await openRig({ $, on, sessionId: SESSION_A })
  const band = await mountBand(rig)
  await turnAutoOn(rig, 45)

  await switchSession(rig, 'clear', SESSION_B)
  await rig.clock.advance(MINUTE)
  expect(await labelOf(band, 'auto'), 'off in a new session').toBe('Auto off')

  await switchSession(rig, 'resume', SESSION_A)
  await rig.clock.advance(MINUTE)
  expect(await labelOf(band, 'auto'), 'as it was in the resumed one').toBe('Auto 45%')
  await band.unmount()
})

test('the context figure goes at once after an automatic compaction', async ($, on) => {
  const rig = await openRig({ $, on })
  rig.contextAfterCompact = 'none'
  const band = await mountBand(rig)
  await turnAutoOn(rig, 30)

  await runTurn(rig, 80)

  expect(rig.compactTimes, 'the turn compacted').toHaveLength(1)
  await expectShows(band, 'Context —')
  await band.unmount()
})

for (const trigger of ['manual', 'auto'] as const) {
  test(`the engine's new figure shows at once after a compaction with trigger "${trigger}"`, async ($, on) => {
    const rig = await openRig({ $, on })
    rig.contextAfterCompact = 12
    const band = await mountBand(rig)
    await measure(rig, { contextPercent: 80 })

    await $.session.compact({ trigger, messages: [] })
    await rig.clock.settle()

    await expectShows(band, 'Context 12%')
    await band.unmount()
  })
}

// The engine installs what the outermost hook returns, so its own figure can go only after every hook has returned.
// "At once" is held to one second here.
test('the figure goes at once though the engine drops it only after the hooks return', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)
  await measure(rig, { contextPercent: 80 })

  await $.session.compact({ trigger: 'manual', messages: [] })
  rig.contextPercent = undefined
  await rig.clock.advance(SECOND)

  await expectShows(band, 'Context —')
  await band.unmount()
})
