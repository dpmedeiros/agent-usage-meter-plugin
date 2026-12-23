import { describe, expect, test } from 'claude-code/testing'
import { formatDuration } from './format'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

type Duration = readonly [ms: number, expected: string]

const UNDER_A_MINUTE: readonly Duration[] = [
  [-HOUR, '<1m'],
  [-1, '<1m'],
  [0, '<1m'],
  [1, '<1m'],
  [MINUTE - 1, '<1m'],
]

const TWO_LARGEST_UNITS: readonly Duration[] = [
  [MINUTE, '1m'],
  [9 * MINUTE, '9m'],
  [2 * HOUR + 10 * MINUTE, '2h 10m'],
  [3 * DAY + 4 * HOUR, '3d 4h'],
  [12 * DAY + 13 * HOUR, '12d 13h'],
]

// One millisecond short of the next unit. Rounding to nearest gives "10m", "60m" or "24h 0m".
const ROUNDED_DOWN: readonly Duration[] = [
  [10 * MINUTE - 1, '9m'],
  [HOUR - 1, '59m'],
  [2 * HOUR + 11 * MINUTE - 1, '2h 10m'],
  [DAY - 1, '23h 59m'],
  [3 * DAY + 5 * HOUR - 1, '3d 4h'],
]

// The last case has no hours but some minutes: skipping the zero unit gives "1d 59m".
const ZERO_UNITS: readonly Duration[] = [
  [HOUR, '1h 0m'],
  [2 * HOUR, '2h 0m'],
  [2 * HOUR + MINUTE - 1, '2h 0m'],
  [DAY, '1d 0h'],
  [7 * DAY, '7d 0h'],
  [DAY + 59 * MINUTE, '1d 0h'],
]

describe('formatDuration', () => {
  for (const [ms, expected] of UNDER_A_MINUTE) {
    test(`shows ${ms} ms as less than a minute`, () => {
      expect(formatDuration(ms)).toBe(expected)
    })
  }

  for (const [ms, expected] of TWO_LARGEST_UNITS) {
    test(`writes ${ms} ms in its largest units: ${expected}`, () => {
      expect(formatDuration(ms)).toBe(expected)
    })
  }

  for (const [ms, expected] of ROUNDED_DOWN) {
    test(`rounds ${ms} ms down: ${expected}`, () => {
      expect(formatDuration(ms)).toBe(expected)
    })
  }

  for (const [ms, expected] of ZERO_UNITS) {
    test(`keeps the zero unit of ${ms} ms: ${expected}`, () => {
      expect(formatDuration(ms)).toBe(expected)
    })
  }
})
