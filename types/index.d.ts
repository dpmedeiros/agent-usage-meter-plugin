/** Whether the band shows one line or one row per limit. All sessions share it. */
export type UsageMeterLayout = 'collapsed' | 'expanded'

/** One rate limit as the engine reported it. `resetsAt` is left out, never undefined, when the engine gave none. */
export type UsageMeterLimit = { kind: string; percentUsed: number; resetsAt?: string }

/**
 * The latest non-empty report of the rate limits, taken at `readAt` (epoch milliseconds). `isLive` is false while
 * it is only what an earlier session saved, or what the engine has since stopped reporting.
 */
export type UsageMeterReading = { readAt: number; isLive: boolean; limits: UsageMeterLimit[] }

/** A setting this session holds. `isUnsaved` is true until the store has it; until then no saved value replaces it. */
export type UsageMeterHeld<T> = { value: T; isUnsaved: boolean }

/**
 * A session's automatic compaction setting as held. `percent` is left out while no threshold is known. `choices` counts
 * the choices made for the session, so that a choice that waited can tell a later one was made; it is left out, meaning
 * none, until one is made, and loading or saving a setting does not change it.
 */
export type UsageMeterHeldAuto = { isOn: boolean; percent?: number; isUnsaved: boolean; choices?: number }

declare module 'claude-code' {
  interface PluginState {
    /** What the band reads. Each value is a redraw trigger as well: the store is what persists. */
    'usage-meter': {
      /** The settings every session shares, and what decides what this session shows: the store only persists them. */
      shared: Shaped<{ isOn: UsageMeterHeld<boolean>; layout: UsageMeterHeld<UsageMeterLayout> }>
      /**
       * Each session's automatic compaction setting, by session ID: null until it has been loaded from the store or
       * chosen, and drawn as off until then.
       */
      auto: StateFamily<Shaped<UsageMeterHeldAuto | null>>
      /** The reading the band shows, or null before there is one. */
      reading: UsageMeterReading | null
      /**
       * Counts changes the band must redraw for that no other value carries: the clock, the context figure (which the
       * band reads from the engine as it draws) and a change of session ID.
       */
      pulse: number
    }
  }
}
