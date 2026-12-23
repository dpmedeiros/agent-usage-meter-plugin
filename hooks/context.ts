import type { Tone } from './limits'

/** Context use ready to draw; `text` reads "Context 18%". */
export type ContextView = { text: string; barPercent: number; tone: Tone }

/** Turns the engine's context percentage, if it reports one, into a row (X1, K2). */
export function contextView(percent: number | undefined): ContextView {
  throw new Error('not implemented')
}
