/** The automatic-compaction threshold an option gives, or the default when it is invalid (P6). */
export function thresholdFrom(option: unknown): number {
  throw new Error('not implemented')
}

/** Whether a completed main-conversation turn should start an automatic compaction (P3). */
export function shouldCompact(isOn: boolean, percent: number | undefined, threshold: number): boolean {
  throw new Error('not implemented')
}
