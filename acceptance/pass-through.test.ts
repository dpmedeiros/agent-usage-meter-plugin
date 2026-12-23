// Acceptance: C1-C3. The mod keeps to its permitted sources, and never blocks or changes what passes through it.
import { expect, test } from 'claude-code/testing'

import {
  ENGINE_ANSWER,
  HOUR,
  SECOND,
  SUMMARY,
  ask,
  expand,
  expectBandPresent,
  limit,
  measure,
  mountBand,
  openRig,
  press,
  runCommand,
  runTurn,
  turnEnd,
} from './kit'
import type { Rig, RigSetup } from './kit'

type Condition = { name: string; setup: Pick<RigSetup, 'isStoreBroken' | 'isUsageBroken'> }

const CONDITIONS: Condition[] = [
  { name: 'when everything works', setup: {} },
  { name: 'when $.store rejects', setup: { isStoreBroken: true } },
  { name: 'when $.session.usage rejects', setup: { isUsageBroken: true } },
]

/** Automatic compaction on and the context over its threshold, so the mod has work to do at the turn's end. */
async function giveTheModWork(rig: Rig): Promise<void> {
  await ask(rig, 'auto on')
  await measure(rig, { limits: [limit(rig, 'five_hour', { percentUsed: 42, resetsIn: HOUR })], contextPercent: 80 })
}

test('a session of every feature uses no network, process, file, model or conversation', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)
  await expectBandPresent(band)

  await giveTheModWork(rig)
  await expand(band)
  await press(band, 'compact')
  await press(band, 'auto')
  await press(band, 'auto')
  await runTurn(rig, 80)
  await ask(rig, 'off')
  await ask(rig, 'on')
  await rig.clock.advance(HOUR)

  expect(rig.forbiddenCalls, 'nothing outside the permitted sources was called').toEqual([])
  await band.unmount()
})

for (const { name, setup } of CONDITIONS) {
  test(`${name}, a prompt reaches the engine unchanged and its result comes back`, async ($, on) => {
    const rig = await openRig({ $, on, ...setup })
    await giveTheModWork(rig)
    const sent = { text: 'Rename the helper', wait: false, origin: { kind: 'composer' } } as const

    const result = await $.prompt.submit(sent)

    expect(rig.submits, 'the prompt as sent').toEqual([sent])
    expect(result.text, 'the engine result').toBe(sent.text)
  })

  test(`${name}, a turn reaches the engine unchanged and its results come back`, async ($, on) => {
    const rig = await openRig({ $, on, ...setup })
    await giveTheModWork(rig)
    const start = { text: 'Rename the helper', turnId: 'turn-1' }
    const step = { turnId: 'turn-1', index: 0, model: 'session-model', messageCount: 3 }
    const end = turnEnd('turn-1')

    const started = await $.turn.start(start)
    const stream = $.turn.step(step)
    const chunk = await stream.next()
    const stepped = await stream.next()
    const ended = await $.turn.complete(end)
    await rig.clock.advance(10 * SECOND)

    expect(rig.starts, 'the start as sent').toEqual([start])
    expect(rig.steps, 'the step as sent').toEqual([step])
    expect(rig.completes, 'the end as sent').toEqual([end])
    expect(started.turnId).toBe('turn-1')
    expect(chunk.value).toMatchObject({ text: ENGINE_ANSWER })
    expect(stepped.value).toMatchObject({ answer: ENGINE_ANSWER })
    expect(ended.text, 'the engine result').toBe('engine closed turn-1')
  })

  test(`${name}, a compaction reaches the engine unchanged and its result comes back`, async ($, on) => {
    const rig = await openRig({ $, on, ...setup })
    await giveTheModWork(rig)
    const messages = [{ role: 'user' as const, text: 'Rename the helper', toolUses: [] }]
    const manual = { trigger: 'manual' as const, instructions: 'keep the plan', messages }
    const automatic = { trigger: 'auto' as const, messages }

    const compacted = await $.session.compact(manual)
    rig.compact = { kind: 'skips', reason: 'Nothing to compact yet' }
    const skipped = await $.session.compact(automatic)

    expect(rig.compactions, 'the compactions as sent').toEqual([manual, automatic])
    expect(compacted.messages?.map(message => message.text), 'the engine summary').toEqual([SUMMARY.text])
    expect(skipped.skip, 'the engine skip').toBe('Nothing to compact yet')
  })
}

test('another command is left to the engine', async ($, on) => {
  const rig = await openRig({ $, on })
  const sent = { command: 'other', args: 'off' }

  const result = await runCommand(rig, sent)

  expect(rig.engineCommands.map(({ command, args }) => ({ command, args }))).toEqual([sent])
  expect(result.text).toBe('ENGINE other')
})
