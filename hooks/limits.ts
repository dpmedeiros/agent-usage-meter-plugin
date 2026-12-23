import { clampPercent, formatDuration, roundHalfUp } from './format'

/** One limit as the engine reports it; `resetsAt` is ISO 8601. */
export type Reading = { kind: string; percentUsed: number; resetsAt?: string }

export type Tone = 'normal' | 'warning' | 'error'

/**
 * One limit ready to draw. `resetText` is the bare duration ("2h 10m"); `forecastText` is such as
 * "on pace for 71%". `isForecastAlarm` is true when F4 or F5 applies.
 */
export type LimitView = {
  label: string
  percentText: string
  barPercent: number
  resetText?: string
  forecastText?: string
  tone: Tone
  isForecastAlarm: boolean
}

const HOUR_MS = 3_600_000

type LimitKind = { kind: string; label: string; windowMs?: number }

// In display order (L1). Only `five_hour` and `seven_day` have a known window to forecast over.
const LIMIT_KINDS: readonly LimitKind[] = [
  { kind: 'five_hour', label: '5h', windowMs: 5 * HOUR_MS },
  { kind: 'seven_day', label: 'Week', windowMs: 7 * 24 * HOUR_MS },
  { kind: 'spend_limit', label: 'Spend' },
]

const WARNING_FROM = 75
const ERROR_FROM = 90
const FULL = 100
const ISO_DATE = /^\d{4}-\d{2}-\d{2}/

type Forecast = { text: string; isAlarm: boolean }

type Window = { startMs: number; lengthMs: number }

/** Whether the band shows limits of this kind (L1). */
export function isShownKind(kind: string): boolean {
  return LIMIT_KINDS.some(spec => spec.kind === kind)
}

/** Turns readings into rows (L1-L4, L6, F1-F5, K1). `readAt` and `now` are epoch milliseconds. */
export function limitViews(readings: readonly Reading[], readAt: number, now: number): LimitView[] {
  return LIMIT_KINDS.flatMap(spec => {
    const reading = readings.find(candidate => candidate.kind === spec.kind)

    return reading === undefined ? [] : viewOf(spec, reading, readAt, now)
  })
}

/** The view of one reading, or none when its limit has reset (L6). */
function viewOf(spec: LimitKind, reading: Reading, readAt: number, now: number): LimitView[] {
  const { percentUsed } = reading
  const resetsAt = parseTime(reading.resetsAt)

  if (!Number.isFinite(percentUsed) || (resetsAt !== undefined && resetsAt <= now)) {
    return []
  }

  const window = windowOf(spec, resetsAt)
  const forecast = forecastOf(percentUsed, window, readAt, now)
  const isAlarm = forecast?.isAlarm === true
  const view: LimitView = {
    label: spec.label,
    percentText: `${roundHalfUp(percentUsed)}%`,
    barPercent: clampPercent(roundHalfUp(percentUsed)),
    tone: isAlarm ? 'error' : toneOf(percentUsed),
    isForecastAlarm: isAlarm,
  }

  if (resetsAt !== undefined) {
    view.resetText = formatDuration(resetsAt - now)
  }
  if (forecast !== undefined) {
    view.forecastText = forecast.text
  }

  return [view]
}

/** The epoch milliseconds of an ISO 8601 time, or undefined when it is absent or not a time (R3). */
function parseTime(value: string | undefined): number | undefined {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) {
    return undefined
  }

  const time = Date.parse(value)

  return Number.isNaN(time) ? undefined : time
}

function windowOf(spec: LimitKind, resetsAt: number | undefined): Window | undefined {
  if (spec.windowMs === undefined || resetsAt === undefined) {
    return undefined
  }

  return { startMs: resetsAt - spec.windowMs, lengthMs: spec.windowMs }
}

function toneOf(percentUsed: number): Tone {
  if (percentUsed >= ERROR_FROM) {
    return 'error'
  }

  return percentUsed >= WARNING_FROM ? 'warning' : 'normal'
}

/** The forecast of a limit, or none: R2 and F5 first, then F1-F4 where the window is known. */
function forecastOf(
  percentUsed: number,
  window: Window | undefined,
  readAt: number,
  now: number,
): Forecast | undefined {
  if (percentUsed >= FULL) {
    return { text: 'limit reached', isAlarm: true }
  }

  if (window === undefined) {
    return undefined
  }

  const elapsed = readAt - window.startMs

  // No forecast until a tenth of the window has elapsed (F2). Multiplying keeps exactly a tenth exact.
  if (elapsed * 10 < window.lengthMs) {
    return undefined
  }

  if (percentUsed * window.lengthMs < FULL * elapsed) {
    return { text: `on pace for ${paceOf(percentUsed, window.lengthMs, elapsed)}%`, isAlarm: false }
  }

  return runOutForecast(window.startMs + (elapsed * FULL) / percentUsed, now)
}

function paceOf(percentUsed: number, windowMs: number, elapsed: number): number {
  return Math.max(0, Math.floor((percentUsed * windowMs) / elapsed))
}

function runOutForecast(runOutAt: number, now: number): Forecast {
  if (runOutAt <= now) {
    return { text: 'may have run out', isAlarm: true }
  }

  return { text: `runs out in ${formatDuration(runOutAt - now)}`, isAlarm: true }
}
