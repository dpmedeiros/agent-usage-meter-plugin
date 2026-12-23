/** Whether the band shows one line or one row per limit. All sessions share it. */
export type UsageMeterLayout = 'collapsed' | 'expanded'

declare module 'claude-code' {
  interface PluginState {
    /** What the band reads. */
    'usage-meter': {
      layout: UsageMeterLayout
    }
  }
}
