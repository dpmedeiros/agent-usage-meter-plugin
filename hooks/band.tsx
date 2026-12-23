import type { Elements } from 'claude-code'

import { barWidthFor, collapsedSegments, detailsOf, NO_LIMITS_TEXT } from './band-model'
import type { BandModel, Segment } from './band-model'
import type { BandView } from './band-data'
import { contextValue, CONTEXT_LABEL } from './context'
import type { ContextView } from './context'
import type { LimitView, Tone } from './limits'

type Ui = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button'>

/** What the buttons do. Each returns at once, and none rejects. */
export type Actions = { compact: () => void; auto: () => Promise<void>; layout: () => Promise<void> }

/** Where and how wide the band is drawn. */
export type Surroundings = { ui: Ui; isTerminal: boolean; columns: number }

const LABEL_WIDTH = 7
const PERCENT_WIDTH = 5
const GAP = 1
const THIN_BAR_HEIGHT = 0.3

/** The band as a tree of the surface's elements (B2-B4). */
export function drawBand(surroundings: Surroundings, view: BandView, actions: Actions) {
  const { Box } = surroundings.ui
  const buttons = drawButtons(surroundings.ui, view, actions)

  if (view.layout === 'collapsed') {
    return (
      <Box flexDirection="row" flexWrap="wrap" columnGap={GAP}>
        {collapsedSegments(view.model).map(segment => drawSegment(surroundings.ui, segment))}
        {buttons}
      </Box>
    )
  }

  return (
    <Box flexDirection="column">
      {drawRows(surroundings, view.model)}
      {buttons}
    </Box>
  )
}

function colorOf(tone: Tone): string | undefined {
  return tone === 'normal' ? undefined : tone
}

function fillColorOf(tone: Tone): string {
  return tone === 'normal' ? 'success' : tone
}

function drawSegment({ Text }: Ui, segment: Segment) {
  return <Text color={colorOf(segment.tone)}>{segment.text}</Text>
}

function drawButtons({ Box, Button }: Ui, view: BandView, actions: Actions) {
  const layoutLabel = view.layout === 'collapsed' ? 'Expand' : 'Collapse'

  return (
    <Box columnGap={GAP}>
      <Button key="compact" label="Compact" onPress={actions.compact} />
      <Button key="auto" label={view.autoLabel} onPress={actions.auto} />
      <Button key="layout" label={layoutLabel} onPress={actions.layout} />
    </Box>
  )
}

function drawRows(surroundings: Surroundings, model: BandModel) {
  const { Box, Text } = surroundings.ui
  const limits =
    model.limits.length === 0
      ? [<Text dimColor>{NO_LIMITS_TEXT}</Text>]
      : model.limits.map(view => drawLimit(surroundings, view))
  const asOf = model.asOfText === undefined ? [] : [<Text dimColor>{model.asOfText}</Text>]

  return (
    <Box flexDirection="column">
      {limits}
      {asOf}
      {drawContext(surroundings, model.context)}
    </Box>
  )
}

function drawLimit(surroundings: Surroundings, view: LimitView) {
  const { Box, Text } = surroundings.ui
  const { reset, forecast } = detailsOf(view)
  const forecastColor = view.isForecastAlarm ? 'error' : undefined

  return (
    <Box flexDirection="row" flexWrap="wrap" columnGap={GAP}>
      <Box width={LABEL_WIDTH}>
        <Text>{view.label}</Text>
      </Box>
      {drawBar(surroundings, view.barPercent, view.tone)}
      <Box width={PERCENT_WIDTH}>
        <Text color={colorOf(view.tone)}>{view.percentText}</Text>
      </Box>
      <Box columnGap={GAP}>
        {reset === undefined ? [] : [<Text dimColor>{reset}</Text>]}
        {forecast === undefined ? [] : [<Text color={forecastColor}>{forecast}</Text>]}
      </Box>
    </Box>
  )
}

function drawContext(surroundings: Surroundings, view: ContextView) {
  const { Box, Text } = surroundings.ui

  return (
    <Box flexDirection="row" flexWrap="wrap" columnGap={GAP}>
      <Box width={LABEL_WIDTH}>
        <Text>{CONTEXT_LABEL}</Text>
      </Box>
      {drawBar(surroundings, view.barPercent, view.tone)}
      <Box width={PERCENT_WIDTH}>
        <Text color={colorOf(view.tone)}>{contextValue(view)}</Text>
      </Box>
    </Box>
  )
}

/** A coloured bar of whole-percent width in a track: a thin line off the terminal, a full cell on it. */
function drawBar({ ui, isTerminal, columns }: Surroundings, percent: number, tone: Tone) {
  const { Box } = ui
  const height = isTerminal ? 1 : THIN_BAR_HEIGHT
  const track = isTerminal ? 'userMessageBackground' : 'promptBorder'

  return (
    <Box width={barWidthFor(columns)} height={height} backgroundColor={track}>
      <Box width={`${percent}%`} height={height} backgroundColor={fillColorOf(tone)} />
    </Box>
  )
}
