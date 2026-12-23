// Acceptance: L5-L7, F1 and R1. A restart is a new test over the same disk: each test loads the mod afresh, and only
// the disk is carried over. The restart tests therefore run in order and cannot be run singly.
import { expect, test } from 'claude-code/testing'

import {
  DAY,
  HOUR,
  MINUTE,
  SESSION_B,
  START,
  SURFACES,
  createDisk,
  expand,
  expectHides,
  expectShows,
  limit,
  measure,
  mountBand,
  openRig,
} from './kit'
import type { Rig, Surface } from './kit'

const FIVE_HOUR = { percentUsed: 42, resetsIn: 2 * HOUR + 10 * MINUTE }
const SEVEN_DAY = { percentUsed: 40, resetsIn: 3 * DAY + 12 * HOUR }

function reading(rig: Rig) {
  return [limit(rig, 'five_hour', FIVE_HOUR), limit(rig, 'seven_day', SEVEN_DAY)]
}

function defineRestartTests(surface: Surface): void {
  const disk = createDisk()

  test(`on ${surface}: a live reading carries no age`, async ($, on) => {
    const rig = await openRig({ $, on, disk })
    const band = await mountBand(rig, surface)
    await expectShows(band, 'limits not reported yet')

    await measure(rig, { limits: reading(rig), contextPercent: 20 })

    await expectShows(band, '5h 42% (2h 10m)', 'Week 40% (3d 12h)')
    await expectHides(band, 'as of', 'limits not reported yet')
    await band.unmount()
  })

  test(`on ${surface}: a restart shows the saved reading with its age until a live one comes`, async ($, on) => {
    const rig = await openRig({ $, on, disk, now: START + 47 * MINUTE, sessionId: SESSION_B })
    const band = await mountBand(rig, surface)
    await expectShows(band, '5h 42% (1h 23m)', 'Week 40% (3d 11h)', 'as of 47m ago')

    await measure(rig, { limits: [], contextPercent: 21 })
    await rig.clock.advance(MINUTE)
    await expectShows(band, '5h 42% (1h 22m)', 'as of 48m ago')

    const live = { percentUsed: 50, resetsIn: HOUR + 22 * MINUTE }
    await measure(rig, { limits: [limit(rig, 'five_hour', live), ...reading(rig).slice(1)] })
    await expectShows(band, '5h 50% (1h 22m)')
    await expectHides(band, 'as of', '42%')
    await band.unmount()
  })

  test(`on ${surface}: a restart after one limit reset shows only the other`, async ($, on) => {
    const rig = await openRig({ $, on, disk, now: START + 3 * HOUR + 48 * MINUTE })
    const band = await mountBand(rig, surface)

    await expectShows(band, 'Week 40%', 'as of 3h 0m ago')
    await expectHides(band, '5h 50%', '5h 42%')
    await band.unmount()
  })

  test(`on ${surface}: a restart after every limit reset shows none`, async ($, on) => {
    const rig = await openRig({ $, on, disk, now: START + 8 * DAY })
    const band = await mountBand(rig, surface)

    await expectShows(band, 'limits not reported yet')
    await expectHides(band, 'Week', '40%', '50%')
    await band.unmount()
  })
}

for (const surface of SURFACES) {
  defineRestartTests(surface)
}

test('a live limit is dropped at the moment it resets', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)
  await measure(rig, { limits: reading(rig) })
  await rig.clock.advance(FIVE_HOUR.resetsIn - MINUTE)
  await expectShows(band, '5h 42% (1m)', 'Week 40%')

  await rig.clock.advance(MINUTE)

  await expectShows(band, 'Week 40%')
  await expectHides(band, '5h 42%')
  await band.unmount()
})

const forecastDisk = createDisk()

test('a live reading gives a forecast', async ($, on) => {
  const rig = await openRig({ $, on, disk: forecastDisk })
  const band = await mountBand(rig)
  await measure(rig, { limits: reading(rig) })

  await expand(band)

  await expectShows(band, 'on pace for 74%')
  await band.unmount()
})

test('after a restart the saved reading keeps the forecast it had when taken', async ($, on) => {
  const rig = await openRig({ $, on, disk: forecastDisk, now: START + 47 * MINUTE })
  const band = await mountBand(rig)

  await expectShows(band, 'on pace for 74%', 'as of 47m ago')
  expect(rig.limits, 'the engine has reported no live reading').toEqual([])
  await band.unmount()
})
