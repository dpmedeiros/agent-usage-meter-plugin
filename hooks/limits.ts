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

/** Turns readings into rows (L1-L4, L6, F1-F5, K1). `readAt` and `now` are epoch milliseconds. */
export function limitViews(readings: readonly Reading[], readAt: number, now: number): LimitView[] {
  throw new Error('not implemented')
}
