/** Whether the band shows one line or one row per limit. All sessions share it. */
export type UsageMeterLayout = 'collapsed' | 'expanded'

/** One rate limit as the engine reported it. `resetsAt` is left out, never undefined, when the engine gave none. */
export type UsageMeterLimit = { kind: string; percentUsed: number; resetsAt?: string }

/**
 * The latest non-empty report of the rate limits, taken at `readAt` (epoch milliseconds). `isLive` is false while
 * it is only what an earlier session saved, or what the engine has since stopped reporting.
 */
export type UsageMeterReading = { readAt: number; isLive: boolean; limits: UsageMeterLimit[] }

declare module 'claude-code' {
  interface PluginState {
    /** What the band reads. Each value is a redraw trigger as well: the store is what persists. */
    'usage-meter': {
      layout: UsageMeterLayout
      /** Whether the band is shown, for all sessions. Off also suspends automatic compaction. */
      isOn: boolean
      /** The reading the band shows, or null before there is one. */
      reading: UsageMeterReading | null
      /** The engine's context percentage, or null when it reports none. */
      contextPercent: number | null
      /** Counts changes the band must redraw for that no other value carries: the clock and the session's settings. */
      pulse: number
    }
  }
}
