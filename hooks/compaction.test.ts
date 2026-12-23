import { describe, expect, test } from 'claude-code/testing'
import { shouldCompact, thresholdFrom } from './compaction'

const IN_RANGE: readonly number[] = [15, 16, 45, 98, 99]

const NOT_WHOLE: readonly number[] = [15.5, 45.5, 98.9]

const OUT_OF_RANGE: readonly number[] = [-45, 0, 14, 14.9, 99.1, 100, Infinity, -Infinity, NaN]

// '45', [45] and true would all pass a check that first converts the option to a number or compares loosely.
const NOT_A_NUMBER: readonly (readonly [name: string, option: unknown])[] = [
  ['a missing option', undefined],
  ['null', null],
  ['a numeric string', '45'],
  ['an empty string', ''],
  ['a boolean', true],
  ['an array holding a number', [45]],
  ['an object', {}],
]

describe('thresholdFrom', () => {
  for (const option of IN_RANGE) {
    test(`uses ${option}, which is in range`, () => {
      expect(thresholdFrom(option)).toBe(option)
    })
  }

  for (const option of OUT_OF_RANGE) {
    test(`gives the default of 30 for ${option}`, () => {
      expect(thresholdFrom(option)).toBe(30)
    })
  }

  for (const option of NOT_WHOLE) {
    test(`gives the default of 30 for ${option}, which is in range but not whole`, () => {
      expect(thresholdFrom(option)).toBe(30)
    })
  }

  for (const [name, option] of NOT_A_NUMBER) {
    test(`gives the default of 30 for ${name}`, () => {
      expect(thresholdFrom(option)).toBe(30)
    })
  }
})

describe('shouldCompact', () => {
  describe('when automatic compaction is on', () => {
    test('waits while context is just below the threshold', () => {
      expect(shouldCompact(true, 44.9, 45)).toBe(false)
    })

    test('compacts when context is exactly at the threshold', () => {
      expect(shouldCompact(true, 45, 45)).toBe(true)
    })

    test('compacts when context is above the threshold', () => {
      expect(shouldCompact(true, 46, 45)).toBe(true)
    })

    test('does not compact when the engine reports no context figure', () => {
      expect(shouldCompact(true, undefined, 45)).toBe(false)
    })
  })

  test('never compacts when automatic compaction is off', () => {
    expect(shouldCompact(false, 99, 45)).toBe(false)
  })
})
