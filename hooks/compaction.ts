export const DEFAULT_THRESHOLD = 30
export const MIN_THRESHOLD = 15
export const MAX_THRESHOLD = 99

/** Whether `percent` is a whole number a threshold may be. */
export function isThreshold(percent: unknown): percent is number {
  const isWhole = typeof percent === 'number' && Number.isInteger(percent)

  return isWhole && percent >= MIN_THRESHOLD && percent <= MAX_THRESHOLD
}

/** The automatic-compaction threshold an option gives, or the default when it is invalid (P6). */
export function thresholdFrom(option: unknown): number {
  return isThreshold(option) ? option : DEFAULT_THRESHOLD
}

/** Whether a completed main-conversation turn should start an automatic compaction (P3). */
export function shouldCompact(isOn: boolean, percent: number | undefined, threshold: number): boolean {
  return isOn && percent !== undefined && percent >= threshold
}
