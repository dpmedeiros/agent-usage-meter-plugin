import { describe, expect, test } from 'claude-code/testing'
import { parseRequest, type Request } from './command'

type Case = readonly [args: string, expected: Request]

const REQUESTS: readonly Case[] = [
  ['on', { kind: 'band', isOn: true }],
  ['off', { kind: 'band', isOn: false }],
  ['', { kind: 'status' }],
  ['status', { kind: 'status' }],
  ['auto on', { kind: 'auto', isOn: true }],
  ['auto off', { kind: 'auto', isOn: false }],
  ['auto 45', { kind: 'threshold', percent: 45 }],
]

const SURROUNDED_BY_WHITESPACE: readonly Case[] = [
  ['   ', { kind: 'status' }],
  [' on ', { kind: 'band', isOn: true }],
  ['off\n', { kind: 'band', isOn: false }],
  ['\tstatus', { kind: 'status' }],
  ['  auto off  ', { kind: 'auto', isOn: false }],
  [' auto 45 ', { kind: 'threshold', percent: 45 }],
]

const SPACED_WORDS: readonly Case[] = [
  ['auto   on', { kind: 'auto', isOn: true }],
  ['auto\toff', { kind: 'auto', isOn: false }],
  ['  auto \t 45  ', { kind: 'threshold', percent: 45 }],
]

const THRESHOLD_BOUNDS: readonly Case[] = [
  ['auto 14', { kind: 'usage' }],
  ['auto 15', { kind: 'threshold', percent: 15 }],
  ['auto 99', { kind: 'threshold', percent: 99 }],
  ['auto 100', { kind: 'usage' }],
]

// Number() reads '2e1' as 20 and '0x20' as 32; parseInt() reads '45.5', '45%' and '45abc' as 45.
const NOT_A_PERCENTAGE: readonly string[] = [
  'auto 0',
  'auto -45',
  'auto +45',
  'auto 045',
  'auto 45.0',
  'auto 45.5',
  'auto 45%',
  'auto 45abc',
  'auto 2e1',
  'auto 0x20',
  'auto NaN',
]

// 'toString' would be found by a lookup in a plain object.
const UNKNOWN: readonly string[] = [
  'help',
  'toString',
  '45',
  'auto',
  'auto status',
  'auto45',
  'autoon',
  'on off',
  'on 45',
  'off now',
  'status now',
  'auto on 45',
  'auto off now',
  'auto 45 50',
]

const NOT_LOWER_CASE: readonly string[] = ['ON', 'Off', 'STATUS', 'Auto on', 'auto OFF', 'AUTO 45']

describe('parseRequest', () => {
  for (const [args, expected] of REQUESTS) {
    test(`reads ${JSON.stringify(args)} as ${JSON.stringify(expected)}`, () => {
      expect(parseRequest(args)).toEqual(expected)
    })
  }

  for (const [args, expected] of SURROUNDED_BY_WHITESPACE) {
    test(`ignores the whitespace around ${JSON.stringify(args)}`, () => {
      expect(parseRequest(args)).toEqual(expected)
    })
  }

  for (const [args, expected] of SPACED_WORDS) {
    test(`accepts the whitespace between the words of ${JSON.stringify(args)}`, () => {
      expect(parseRequest(args)).toEqual(expected)
    })
  }

  for (const [args, expected] of THRESHOLD_BOUNDS) {
    test(`reads ${JSON.stringify(args)} at the edge of the range as ${JSON.stringify(expected)}`, () => {
      expect(parseRequest(args)).toEqual(expected)
    })
  }

  for (const args of NOT_A_PERCENTAGE) {
    test(`answers with usage for ${JSON.stringify(args)}, which is no two-digit percentage in range`, () => {
      expect(parseRequest(args)).toEqual({ kind: 'usage' })
    })
  }

  for (const args of NOT_LOWER_CASE) {
    test(`answers with usage for ${JSON.stringify(args)}, which is not lower case`, () => {
      expect(parseRequest(args)).toEqual({ kind: 'usage' })
    })
  }

  for (const args of UNKNOWN) {
    test(`answers with usage for ${JSON.stringify(args)}, which is no known request`, () => {
      expect(parseRequest(args)).toEqual({ kind: 'usage' })
    })
  }
})
