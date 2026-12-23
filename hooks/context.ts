import { clampPercent, roundHalfUp } from './format'
import type { Tone } from './limits'

/** Context use ready to draw; `text` reads "Context 18%". */
export type ContextView = { text: string; barPercent: number; tone: Tone }

export const CONTEXT_LABEL = 'Context'

const WARNING_FROM = 50
const ERROR_FROM = 80

/** Turns the engine's context percentage, if it reports one, into a row (X1, K2). */
export function contextView(percent: number | undefined): ContextView {
  if (percent === undefined || !Number.isFinite(percent)) {
    return { text: `${CONTEXT_LABEL} \u2014`, barPercent: 0, tone: 'normal' }
  }

  const rounded = roundHalfUp(percent)

  return { text: `${CONTEXT_LABEL} ${rounded}%`, barPercent: clampPercent(rounded), tone: toneOf(percent) }
}

/** The part of a context row's text after its label: "18%", or a dash. */
export function contextValue(view: ContextView): string {
  return view.text.slice(CONTEXT_LABEL.length).trim()
}

function toneOf(percent: number): Tone {
  if (percent >= ERROR_FROM) {
    return 'error'
  }

  return percent >= WARNING_FROM ? 'warning' : 'normal'
}
