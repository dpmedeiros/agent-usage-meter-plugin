import type { UsageMeterReading } from '../types'
import { contextView } from './context'
import type { ContextView } from './context'
import { formatDuration } from './format'
import { limitViews } from './limits'
import type { LimitView, Tone } from './limits'

export const NO_LIMITS_TEXT = 'limits not reported yet'

/** Everything the band says, before it is laid out. */
export type BandModel = {
  limits: LimitView[]
  /** "as of 47m ago", when the limits are not from this session's engine (L5, R12). */
  asOfText?: string
  context: ContextView
}

/** A run of the collapsed line, in one colour. */
export type Segment = { text: string; tone: Tone }

export function bandModel(reading: UsageMeterReading | null, contextPercent: number | null, now: number): BandModel {
  const limits = reading === null ? [] : limitViews(reading.limits, reading.readAt, now)
  const context = contextView(contextPercent ?? undefined)

  if (reading === null || reading.isLive || limits.length === 0) {
    return { limits, context }
  }

  return { limits, context, asOfText: `as of ${formatDuration(now - reading.readAt)} ago` }
}

/** The collapsed band's text: each limit, the age of the reading, then context (B3). */
export function collapsedSegments(model: BandModel): Segment[] {
  const limits: Segment[] =
    model.limits.length === 0 ? [{ text: NO_LIMITS_TEXT, tone: 'normal' }] : model.limits.map(collapsedLimit)
  const asOf: Segment[] = model.asOfText === undefined ? [] : [{ text: model.asOfText, tone: 'normal' }]

  return [...limits, ...asOf, { text: model.context.text, tone: model.context.tone }]
}

/** "5h 42% (2h 10m)", with the forecast after it only when it is an alarm. */
function collapsedLimit(view: LimitView): Segment {
  const reset = view.resetText === undefined ? '' : ` (${view.resetText})`
  const alarm = view.isForecastAlarm && view.forecastText !== undefined ? ` ${view.forecastText}` : ''

  return { text: `${view.label} ${view.percentText}${reset}${alarm}`, tone: view.tone }
}

/** What an expanded row says after its bar and percentage: "resets in 2h 10m", then the forecast. */
export function detailsOf(view: LimitView): { reset?: string; forecast?: string } {
  const details: { reset?: string; forecast?: string } = {}

  if (view.resetText !== undefined) {
    details.reset = `resets in ${view.resetText}`
  }
  if (view.forecastText !== undefined) {
    details.forecast = view.forecastText
  }

  return details
}

const WIDE = 90
const MEDIUM = 60
const NARROW = 40

/** The width of a bar, in cells, for a band of `columns`: the room left over for words shrinks with it. */
export function barWidthFor(columns: number): number {
  if (columns >= WIDE) {
    return 20
  }
  if (columns >= MEDIUM) {
    return 14
  }

  return columns >= NARROW ? 8 : 5
}
