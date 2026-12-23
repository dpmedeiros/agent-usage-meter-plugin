import { describe, expect, test } from 'claude-code/testing'
import { limitViews, type LimitView, type Reading, type Tone } from './limits'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

// Both windows start together, so a time is written as WINDOW_START plus the time elapsed.
const WINDOW_START = Date.parse('2026-01-05T08:00:00.000Z')
const FIVE_HOUR_RESET = '2026-01-05T13:00:00.000Z'
const SEVEN_DAY_RESET = '2026-01-12T08:00:00.000Z'

// Half of the 5-hour window. A percentage used here projects to twice itself.
const HALFWAY = WINDOW_START + 150 * MINUTE

function fiveHour(percentUsed: number): Reading {
  return { kind: 'five_hour', percentUsed, resetsAt: FIVE_HOUR_RESET }
}

function sevenDay(percentUsed: number): Reading {
  return { kind: 'seven_day', percentUsed, resetsAt: SEVEN_DAY_RESET }
}

type Times = { readAt: number; now: number }

/** The view of a reading that is expected to give exactly one. */
function viewOf(reading: Reading, { readAt, now }: Times): LimitView {
  const [view, ...others] = limitViews([reading], readAt, now)

  if (view === undefined || others.length > 0) {
    throw new Error('expected exactly one view')
  }

  return view
}

/** The view of a reading taken at the current time. */
function liveViewOf(reading: Reading, now: number): LimitView {
  return viewOf(reading, { readAt: now, now })
}

function labelsOf(readings: readonly Reading[], { readAt, now }: Times): string[] {
  return limitViews(readings, readAt, now).map((view) => view.label)
}

// ---------------------------------------------------------------------------------------------------------------
// Which limits are shown (L1, L6)
// ---------------------------------------------------------------------------------------------------------------

describe('the limits shown', () => {
  const live: Times = { readAt: HALFWAY, now: HALFWAY }

  test('are labelled and ordered 5h, Week, Spend, whatever order the engine reports', () => {
    const readings = [{ kind: 'spend_limit', percentUsed: 10 }, sevenDay(10), fiveHour(10)]

    expect(labelsOf(readings, live)).toEqual(['5h', 'Week', 'Spend'])
  })

  test('leave out unknown kinds', () => {
    const readings = [{ kind: 'one_month', percentUsed: 95 }, sevenDay(10), { kind: 'toString', percentUsed: 95 }]

    expect(labelsOf(readings, live)).toEqual(['Week'])
  })

  test('are none when nothing is reported', () => {
    expect(limitViews([], HALFWAY, HALFWAY)).toEqual([])
  })

  test('leave out a live limit whose reset has passed and keep the others', () => {
    const now = Date.parse(FIVE_HOUR_RESET) + 1

    expect(labelsOf([fiveHour(40), sevenDay(1)], { readAt: now, now })).toEqual(['Week'])
  })

  test('leave out a saved limit whose reset passed after the reading was taken', () => {
    const now = Date.parse(FIVE_HOUR_RESET) + 1

    expect(labelsOf([fiveHour(40), sevenDay(1)], { readAt: HALFWAY, now })).toEqual(['Week'])
  })

  test('leave out a spend limit whose reset has passed', () => {
    const now = Date.parse(FIVE_HOUR_RESET) + 1
    const reading = { kind: 'spend_limit', percentUsed: 40, resetsAt: FIVE_HOUR_RESET }

    expect(limitViews([reading], HALFWAY, now)).toEqual([])
  })

  test('leave out a limit that resets exactly now', () => {
    const now = Date.parse(FIVE_HOUR_RESET)

    expect(labelsOf([fiveHour(40), sevenDay(1)], { readAt: HALFWAY, now })).toEqual(['Week'])
  })

  test('keep a limit that resets in one millisecond', () => {
    const now = Date.parse(FIVE_HOUR_RESET) - 1

    expect(viewOf(fiveHour(40), { readAt: HALFWAY, now }).resetText).toBe('<1m')
  })
})

// ---------------------------------------------------------------------------------------------------------------
// Percentage, bar and reset time (L2, L3)
// ---------------------------------------------------------------------------------------------------------------

const ROUNDED: readonly (readonly [percentUsed: number, text: string, barPercent: number])[] = [
  [42.4, '42%', 42],
  [42.5, '43%', 43],
  [42.6, '43%', 43],
]

const NOT_A_TIME: readonly string[] = ['', 'soon', '2026-13-45T99:00:00.000Z']

describe('the percentage and bar', () => {
  test('show a whole percentage as it is', () => {
    const view = liveViewOf(fiveHour(42), HALFWAY)

    expect(view.percentText).toBe('42%')
    expect(view.barPercent).toBe(42)
  })

  for (const [percentUsed, text, barPercent] of ROUNDED) {
    test(`round ${percentUsed}% half up`, () => {
      const view = liveViewOf(fiveHour(percentUsed), HALFWAY)

      expect(view.percentText).toBe(text)
      expect(view.barPercent).toBe(barPercent)
    })
  }

  test('keep the bar at empty below 0%', () => {
    expect(liveViewOf({ kind: 'spend_limit', percentUsed: -5 }, HALFWAY).barPercent).toBe(0)
  })

  test('fill the bar at exactly 100%', () => {
    const view = liveViewOf(fiveHour(100), HALFWAY)

    expect(view.percentText).toBe('100%')
    expect(view.barPercent).toBe(100)
  })

  test('show more than 100% beside a bar that stops at full', () => {
    const view = liveViewOf(fiveHour(120), HALFWAY)

    expect(view.percentText).toBe('120%')
    expect(view.barPercent).toBe(100)
  })
})

describe('the time to reset', () => {
  test('is measured from the current time, not from the reading', () => {
    const now = HALFWAY + 20 * MINUTE

    expect(viewOf(fiveHour(10), { readAt: HALFWAY, now }).resetText).toBe('2h 10m')
  })

  test('is shown for a spend limit that reports one', () => {
    const reading = { kind: 'spend_limit', percentUsed: 10, resetsAt: FIVE_HOUR_RESET }

    expect(liveViewOf(reading, HALFWAY).resetText).toBe('2h 30m')
  })

  test('and the forecast are left out when the engine gives no reset time', () => {
    const view = liveViewOf({ kind: 'five_hour', percentUsed: 60 }, HALFWAY)

    expect(view.percentText).toBe('60%')
    expect(view.resetText).toBeUndefined()
    expect(view.forecastText).toBeUndefined()
    expect(view.isForecastAlarm).toBe(false)
  })

  for (const resetsAt of NOT_A_TIME) {
    test(`and the forecast are left out when the reset time is ${JSON.stringify(resetsAt)}`, () => {
      const view = liveViewOf({ kind: 'five_hour', percentUsed: 60, resetsAt }, HALFWAY)

      expect(view.percentText).toBe('60%')
      expect(view.resetText).toBeUndefined()
      expect(view.forecastText).toBeUndefined()
      expect(view.isForecastAlarm).toBe(false)
    })
  }
})

// ---------------------------------------------------------------------------------------------------------------
// Forecast (F1-F5)
// ---------------------------------------------------------------------------------------------------------------

describe('the start of the forecast', () => {
  // 10% of 5 hours is 30 minutes. 25% used by then projects to 250%, so an early forecast would be an alarm.
  test('gives none one millisecond before 10% of the 5-hour window has elapsed', () => {
    const view = liveViewOf(fiveHour(25), WINDOW_START + 30 * MINUTE - 1)

    expect(view.forecastText).toBeUndefined()
    expect(view.isForecastAlarm).toBe(false)
    expect(view.tone).toBe('normal')
  })

  test('gives one when exactly 10% of the 5-hour window has elapsed', () => {
    expect(liveViewOf(fiveHour(5), WINDOW_START + 30 * MINUTE).forecastText).toBe('on pace for 50%')
  })

  // 10% of 7 days is 16h 48m.
  test('gives none one millisecond before 10% of the 7-day window has elapsed', () => {
    expect(liveViewOf(sevenDay(5), WINDOW_START + 1008 * MINUTE - 1).forecastText).toBeUndefined()
  })

  test('gives one when exactly 10% of the 7-day window has elapsed', () => {
    expect(liveViewOf(sevenDay(5), WINDOW_START + 1008 * MINUTE).forecastText).toBe('on pace for 50%')
  })

  test('still gives none for a reading taken too early, however late it is now', () => {
    const readAt = WINDOW_START + 20 * MINUTE

    expect(viewOf(fiveHour(5), { readAt, now: HALFWAY }).forecastText).toBeUndefined()
  })
})

describe('the projected use at reset', () => {
  // 35.9 / 0.5 = 71.8. Rounding to nearest, or projecting from the rounded 36%, gives 72.
  test('is rounded down to a whole number', () => {
    expect(liveViewOf(fiveHour(35.9), HALFWAY).forecastText).toBe('on pace for 71%')
  })

  test('is 0% when nothing has been used', () => {
    const view = liveViewOf(fiveHour(0), HALFWAY)

    expect(view.forecastText).toBe('on pace for 0%')
    expect(view.isForecastAlarm).toBe(false)
  })

  // Measuring to the current time would divide by 210 of 300 minutes and give 57%.
  test('uses the time elapsed when the reading was taken, not the current time', () => {
    const now = HALFWAY + HOUR

    expect(viewOf(fiveHour(40), { readAt: HALFWAY, now }).forecastText).toBe('on pace for 80%')
  })

  test('uses a window of 7 days for the weekly limit', () => {
    expect(liveViewOf(sevenDay(40), WINDOW_START + 84 * HOUR).forecastText).toBe('on pace for 80%')
  })

  test('raises no alarm just below 100', () => {
    const view = liveViewOf(fiveHour(49.9), HALFWAY)

    expect(view.forecastText).toBe('on pace for 99%')
    expect(view.isForecastAlarm).toBe(false)
    expect(view.tone).toBe('normal')
  })

  // Running out exactly at the reset, 2h 30m away.
  test('raises the alarm at exactly 100', () => {
    const view = liveViewOf(fiveHour(50), HALFWAY)

    expect(view.forecastText).toBe('runs out in 2h 30m')
    expect(view.isForecastAlarm).toBe(true)
    expect(view.tone).toBe('error')
  })
})

describe('the run-out time', () => {
  // 75% used in 150 minutes runs out 200 minutes into the window. From the reading that is 50 minutes away; with the
  // elapsed time taken from now it would be 56.
  test('is estimated from the reading and counted down from the current time', () => {
    const now = WINDOW_START + 170 * MINUTE

    expect(viewOf(fiveHour(75), { readAt: HALFWAY, now }).forecastText).toBe('runs out in 30m')
  })

  // 75% used in 84 hours runs out 112 hours into the week, 28 hours later.
  test('uses a window of 7 days for the weekly limit', () => {
    expect(liveViewOf(sevenDay(75), WINDOW_START + 84 * HOUR).forecastText).toBe('runs out in 1d 4h')
  })

  test('is still ahead one millisecond before it', () => {
    const now = WINDOW_START + 200 * MINUTE - 1

    expect(viewOf(fiveHour(75), { readAt: HALFWAY, now }).forecastText).toBe('runs out in <1m')
  })

  test('has passed at exactly that time, which keeps the alarm', () => {
    const now = WINDOW_START + 200 * MINUTE
    const view = viewOf(fiveHour(75), { readAt: HALFWAY, now })

    expect(view.forecastText).toBe('may have run out')
    expect(view.isForecastAlarm).toBe(true)
    expect(view.tone).toBe('error')
  })
})

describe('a limit that is used up', () => {
  test('is reported as reached at exactly 100%', () => {
    const view = liveViewOf(fiveHour(100), HALFWAY)

    expect(view.forecastText).toBe('limit reached')
    expect(view.isForecastAlarm).toBe(true)
    expect(view.tone).toBe('error')
  })

  // At 120% the run-out time was 125 minutes into the window, before the reading.
  test('is reported as reached rather than as possibly run out', () => {
    const view = viewOf(fiveHour(120), { readAt: HALFWAY, now: HALFWAY + HOUR })

    expect(view.forecastText).toBe('limit reached')
  })

  test('is reported as reached before 10% of the window has elapsed', () => {
    const view = liveViewOf(fiveHour(100), WINDOW_START + 10 * MINUTE)

    expect(view.forecastText).toBe('limit reached')
    expect(view.isForecastAlarm).toBe(true)
    expect(view.tone).toBe('error')
  })

  for (const kind of ['five_hour', 'seven_day']) {
    test(`is reported as reached for ${kind} without a reset time`, () => {
      const view = liveViewOf({ kind, percentUsed: 100 }, HALFWAY)

      expect(view.forecastText).toBe('limit reached')
      expect(view.isForecastAlarm).toBe(true)
    })
  }

  // Shown as 100%, but the unrounded figure is below it.
  test('is not reported as reached at 99.6%', () => {
    const view = liveViewOf({ kind: 'spend_limit', percentUsed: 99.6 }, HALFWAY)

    expect(view.percentText).toBe('100%')
    expect(view.forecastText).toBeUndefined()
    expect(view.isForecastAlarm).toBe(false)
  })

  test('is reported as reached for a spend limit with a reset time', () => {
    const view = liveViewOf({ kind: 'spend_limit', percentUsed: 100, resetsAt: FIVE_HOUR_RESET }, HALFWAY)

    expect(view.forecastText).toBe('limit reached')
    expect(view.isForecastAlarm).toBe(true)
    expect(view.tone).toBe('error')
  })

  test('is reported as reached for a spend limit without a reset time', () => {
    const view = liveViewOf({ kind: 'spend_limit', percentUsed: 100 }, HALFWAY)

    expect(view.forecastText).toBe('limit reached')
    expect(view.isForecastAlarm).toBe(true)
  })
})

// 80% halfway through a 5-hour window would be an alarm. A spend limit has no known window.
test('a spend limit below 100% gets no forecast, even with a reset time', () => {
  const view = liveViewOf({ kind: 'spend_limit', percentUsed: 80, resetsAt: FIVE_HOUR_RESET }, HALFWAY)

  expect(view.forecastText).toBeUndefined()
  expect(view.isForecastAlarm).toBe(false)
  expect(view.tone).toBe('warning')
})

// ---------------------------------------------------------------------------------------------------------------
// Colours (K1)
// ---------------------------------------------------------------------------------------------------------------

// No reset time, so no forecast can change the colour. 74.6 is shown as 75% and 89.6 as 90%, but the colour goes by
// the unrounded figure.
const TONES_BY_USE: readonly (readonly [percentUsed: number, expected: Tone])[] = [
  [0, 'normal'],
  [74, 'normal'],
  [74.6, 'normal'],
  [75, 'warning'],
  [89, 'warning'],
  [89.6, 'warning'],
  [90, 'error'],
]

describe('the colour of a limit', () => {
  for (const [percentUsed, expected] of TONES_BY_USE) {
    test(`is ${expected} at ${percentUsed}% used without a forecast`, () => {
      expect(liveViewOf({ kind: 'seven_day', percentUsed }, HALFWAY).tone).toBe(expected)
    })
  }

  // 25% used in 30 minutes runs out 2 hours into the window, 1h 30m later.
  test('is error at a low percentage that is forecast to run out', () => {
    const view = liveViewOf(fiveHour(25), WINDOW_START + 30 * MINUTE)

    expect(view.forecastText).toBe('runs out in 1h 30m')
    expect(view.isForecastAlarm).toBe(true)
    expect(view.tone).toBe('error')
  })

  // 285 of 300 minutes is 95% of the window: 76 / 0.95 = 80 and 90 / 0.95 = 94.7.
  test('stays warning at 76% used when the limit is on pace to last', () => {
    const view = liveViewOf(fiveHour(76), WINDOW_START + 285 * MINUTE)

    expect(view.tone).toBe('warning')
    expect(view.isForecastAlarm).toBe(false)
  })

  test('is error at 90% used without a forecast alarm when the limit is on pace to last', () => {
    const view = liveViewOf(fiveHour(90), WINDOW_START + 285 * MINUTE)

    expect(view.forecastText).toBe('on pace for 94%')
    expect(view.tone).toBe('error')
    expect(view.isForecastAlarm).toBe(false)
  })
})
