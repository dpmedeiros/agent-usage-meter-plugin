import { isThreshold } from './compaction'

export type Request =
  | { kind: 'band'; isOn: boolean }
  | { kind: 'status' }
  | { kind: 'auto'; isOn: boolean }
  | { kind: 'threshold'; percent: number }
  | { kind: 'usage' }

const USAGE: Request = { kind: 'usage' }
const TWO_DIGITS = /^[1-9][0-9]$/

/** Reads the arguments of `/usage-meter` into one request (M1-M4). */
export function parseRequest(args: string): Request {
  const trimmed = args.trim()
  const words = trimmed === '' ? [] : trimmed.split(/\s+/)
  const [first, second, ...rest] = words

  if (rest.length > 0) {
    return USAGE
  }

  return second === undefined ? parseSingle(first) : parseAuto(first, second)
}

function parseSingle(word: string | undefined): Request {
  switch (word) {
    case undefined:
    case 'status':
      return { kind: 'status' }
    case 'on':
      return { kind: 'band', isOn: true }
    case 'off':
      return { kind: 'band', isOn: false }
    default:
      return USAGE
  }
}

function parseAuto(first: string | undefined, second: string): Request {
  if (first !== 'auto') {
    return USAGE
  }

  if (second === 'on' || second === 'off') {
    return { kind: 'auto', isOn: second === 'on' }
  }

  const percent = TWO_DIGITS.test(second) ? Number(second) : undefined

  return isThreshold(percent) ? { kind: 'threshold', percent } : USAGE
}
