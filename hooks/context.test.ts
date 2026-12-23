import { describe, expect, test } from 'claude-code/testing'
import { contextView } from './context'
import type { Tone } from './limits'

const ROUNDED: readonly (readonly [percent: number, text: string, barPercent: number])[] = [
  [18.4, 'Context 18%', 18],
  [18.5, 'Context 19%', 19],
  [18.6, 'Context 19%', 19],
]

// 49.6 is shown as 50% and 79.6 as 80%, but the colour goes by the unrounded figure.
const TONES: readonly (readonly [percent: number, expected: Tone])[] = [
  [0, 'normal'],
  [49, 'normal'],
  [49.6, 'normal'],
  [50, 'warning'],
  [79, 'warning'],
  [79.6, 'warning'],
  [80, 'error'],
  [100, 'error'],
]

describe('contextView', () => {
  test('shows the reported percentage as text and bar', () => {
    expect(contextView(18)).toEqual({ text: 'Context 18%', barPercent: 18, tone: 'normal' })
  })

  test('shows a reported zero as a figure', () => {
    expect(contextView(0).text).toBe('Context 0%')
  })

  // The dash is U+2014.
  test('shows a dash and an empty bar in the normal colour when no figure is reported', () => {
    expect(contextView(undefined)).toEqual({ text: 'Context \u2014', barPercent: 0, tone: 'normal' })
  })

  for (const [percent, text, barPercent] of ROUNDED) {
    test(`rounds ${percent}% half up in the text and bar`, () => {
      const view = contextView(percent)

      expect(view.text).toBe(text)
      expect(view.barPercent).toBe(barPercent)
    })
  }

  test('stops the bar at full above 100%', () => {
    expect(contextView(120).barPercent).toBe(100)
  })

  test('keeps the bar at empty below 0%', () => {
    expect(contextView(-5).barPercent).toBe(0)
  })

  for (const [percent, expected] of TONES) {
    test(`gives ${percent}% the ${expected} colour`, () => {
      expect(contextView(percent).tone).toBe(expected)
    })
  }
})
