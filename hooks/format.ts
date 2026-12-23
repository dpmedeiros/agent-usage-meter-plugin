const MINUTE_MS = 60_000
const MINUTES_PER_HOUR = 60
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR

/** Formats a duration in milliseconds by its two largest units (L4). A negative duration counts as zero. */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / MINUTE_MS)

  if (!(minutes >= 1)) {
    return '<1m'
  }

  const days = Math.floor(minutes / MINUTES_PER_DAY)
  const hours = Math.floor((minutes % MINUTES_PER_DAY) / MINUTES_PER_HOUR)

  if (days > 0) {
    return `${days}d ${hours}h`
  }

  return hours > 0 ? `${hours}h ${minutes % MINUTES_PER_HOUR}m` : `${minutes}m`
}

/** Rounds to the nearest whole number, halves going up (R4). */
export function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5)
}

/** Holds a percentage between 0 and 100, the range a bar can draw. */
export function clampPercent(percent: number): number {
  return Math.min(100, Math.max(0, percent))
}
