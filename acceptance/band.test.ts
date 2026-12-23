// Acceptance: B1-B6, and forecasts as drawn (F3, F4, F5 with R2), on the terminal and the desktop.
import { expect, test } from 'claude-code/testing'

import {
  DAY,
  HOUR,
  MINUTE,
  SESSION_B,
  SURFACES,
  ask,
  createDisk,
  expand,
  expectBandAbsent,
  expectBandPresent,
  expectHides,
  expectShows,
  labelOf,
  limit,
  measure,
  mountBand,
  openRig,
  press,
  setSurvey,
  squash,
  wordsOf,
} from './kit'
import type { Rig, Surface } from './kit'

/** 5h: 2h 50m of 5h elapsed, so 42% projects to 74%. Week: half elapsed, so 78% lasts another 23h 41m. */
async function reportLimits(rig: Rig): Promise<void> {
  const onPace = limit(rig, 'five_hour', { percentUsed: 42, resetsIn: 2 * HOUR + 10 * MINUTE })
  const runsOut = limit(rig, 'seven_day', { percentUsed: 78, resetsIn: 3 * DAY + 12 * HOUR })
  await measure(rig, { limits: [runsOut, onPace], contextPercent: 37 })
}

function defineBandTests(surface: Surface): void {
  const disk = createDisk()

  test(`on ${surface}: collapsed shows each limit, then context, with only the run-out forecast`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig, surface)
    await reportLimits(rig)

    await expectShows(band, '5h 42% (2h 10m)', 'Week 78% (3d 12h)', 'runs out in 23h 41m', 'Context 37%')
    await expectHides(band, 'on pace for', 'resets in')
    const words = squash(await wordsOf(band))
    const positions = ['5h42%', 'Week78%', 'Context37%'].map(item => words.indexOf(item))
    expect(positions, '5h, then Week, then Context').toEqual([...positions].sort((a, b) => a - b))
    await band.unmount()
  })

  test(`on ${surface}: expanded shows each limit with its reset time and forecast`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig, surface)
    await reportLimits(rig)

    await expand(band)

    await expectShows(band, '5h', '42%', 'resets in 2h 10m', 'on pace for 74%')
    await expectShows(band, 'Week', '78%', 'resets in 3d 12h', 'runs out in 23h 41m')
    await expectShows(band, 'Context', '37%')
    await band.unmount()
  })

  test(`on ${surface}: a limit at 100% or more shows that it is reached in both layouts`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig, surface)

    await measure(rig, { limits: [{ kind: 'spend_limit', percentUsed: 120 }] })
    await expectShows(band, 'Spend 120%', 'limit reached')

    await expand(band)
    await expectShows(band, 'Spend', '120%', 'limit reached')
    await expectHides(band, 'resets in')
    await band.unmount()
  })

  test(`on ${surface}: both layouts have the Compact, Auto and layout buttons`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig, surface)

    expect(await labelOf(band, 'compact')).toBe('Compact')
    expect(await labelOf(band, 'auto')).toBe('Auto off')
    expect(await labelOf(band, 'layout')).toBe('Expand')

    await press(band, 'layout')
    expect(await labelOf(band, 'compact')).toBe('Compact')
    expect(await labelOf(band, 'auto')).toBe('Auto off')
    expect(await labelOf(band, 'layout')).toBe('Collapse')

    await press(band, 'auto')
    expect(await labelOf(band, 'auto')).toBe('Auto 30%')

    await press(band, 'layout')
    expect(await labelOf(band, 'auto')).toBe('Auto 30%')
    expect(await labelOf(band, 'layout')).toBe('Expand')
    await band.unmount()
  })

  test(`on ${surface}: the band gives way to a survey and returns after it`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig, surface)
    await expectBandPresent(band)

    await setSurvey(band, true)
    await expectBandAbsent(band)

    await setSurvey(band, false)
    await expectBandPresent(band)
    await band.unmount()
  })

  test(`on ${surface}: off removes the band and on brings it back`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig, surface)
    await expectBandPresent(band)

    await ask(rig, 'off')
    await expectBandAbsent(band)

    await ask(rig, 'on')
    await expectBandPresent(band)
    await band.unmount()
  })

  test(`on ${surface}: times in both layouts follow the clock within a minute`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig, surface)
    await reportLimits(rig)
    await expectShows(band, '5h 42% (2h 10m)')

    await rig.clock.advance(MINUTE)
    await expectShows(band, '5h 42% (2h 9m)', 'runs out in 23h 40m')

    await expand(band)
    await rig.clock.advance(MINUTE)
    await expectShows(band, 'resets in 2h 8m', 'runs out in 23h 39m')
    await band.unmount()
  })

  // A restart is a new test over the same disk, so these two run in order.
  test(`on ${surface}: the band starts collapsed and can be expanded`, async ($, on) => {
    const rig = await openRig({ $, on, disk })
    const band = await mountBand(rig, surface)

    await expand(band)

    await band.unmount()
  })

  test(`on ${surface}: another session starts in the layout last chosen`, async ($, on) => {
    const rig = await openRig({ $, on, disk, sessionId: SESSION_B })
    const band = await mountBand(rig, surface)

    expect(await labelOf(band, 'layout'), 'still expanded').toBe('Collapse')
    await band.unmount()
  })
}

for (const surface of SURFACES) {
  defineBandTests(surface)
}
