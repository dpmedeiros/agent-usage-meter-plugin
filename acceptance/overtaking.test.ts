// Acceptance: R25, with M2, M3, P2-P4, R8, R16 and R21-R23. `auto on`, or the button that does the same, may wait for
// the store to tell the session's last threshold. A choice made meanwhile for the same session stands.
import { describe, expect, test } from 'claude-code/testing'

import {
  SECOND,
  SESSION_A,
  SESSION_B,
  SURFACES,
  ask,
  createDisk,
  during,
  finishesAtOnce,
  labelOf,
  leaveRunning,
  measure,
  mountBand,
  openRig,
  press,
  releaseStore,
  runTurn,
  startTurn,
  switchSession,
  turnAutoOn,
  turnEnd,
} from './kit'
import type { Band, Disk, Rig, RigSetup } from './kit'

const AUTO_OFF = 'Automatic compaction is off.'
/** The longest that an answer may take once the store works again. */
const PATIENCE = SECOND

function autoOnAt(percent: number): string {
  return `Automatic compaction is on at ${percent}%.`
}

/** Reads hang from now on, and each will answer what stood when it was asked. Saves work. */
function holdReads(rig: Rig): void {
  rig.readsAsOf = 'ask'
  rig.isReadHung = true
}

/** Makes a choice that waits for a held read, and checks that it is waiting. */
async function startWaiting<T>(rig: Rig, choose: () => Promise<T>): Promise<Promise<T>[]> {
  const heldBefore = rig.hanging.length
  const waiting = choose()
  leaveRunning(waiting)
  expect(await finishesAtOnce(rig, waiting), 'the choice has no answer yet').toBe(false)
  expect(rig.hanging.length, 'the choice asked the store').toBeGreaterThan(heldBefore)

  // In a list, because an async function that returned the promise itself would wait for it.
  return [waiting]
}

async function expectStillWaiting(rig: Rig, waiting: Promise<unknown>): Promise<void> {
  expect(await finishesAtOnce(rig, waiting), 'the earlier choice is still waiting').toBe(false)
}

/** The answer to a command that needs nothing from the store. */
async function askAtOnce(rig: Rig, args: string): Promise<string | undefined> {
  const answer = ask(rig, args)
  leaveRunning(answer)
  expect(await finishesAtOnce(rig, answer), `"${args}" answers at once`).toBe(true)

  return answer
}

async function expectSetting(rig: Rig, setting: string): Promise<void> {
  expect(await during(rig, PATIENCE, ask(rig, 'status'))).toBe(`usage-meter is on. ${setting}`)
}

/** No turn compacts. The same turn does once automatic compaction is on, so the recorder would have shown it. */
async function expectNeverCompacts(rig: Rig): Promise<void> {
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'a turn above the threshold').toHaveLength(0)

  await turnAutoOn(rig, 30)
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'the same turn once it is turned on').toHaveLength(1)
}

async function expectCompactsFrom(rig: Rig, percent: number): Promise<void> {
  await runTurn(rig, percent - 1)
  expect(rig.compactTimes, `a turn that ends at ${percent - 1}%`).toHaveLength(0)

  await runTurn(rig, percent)
  expect(rig.compactTimes, `a turn that ends at ${percent}%`).toHaveLength(1)
}

type Setup = Pick<RigSetup, '$' | 'on'>
type Opened = { rig: Rig; band?: Band }

/** A way to turn automatic compaction on that waits for the store. */
type Waiting = {
  name: string
  /** A session whose reads hang from now on. */
  open: (setup: Setup) => Promise<Opened>
  choose: (opened: Opened) => Promise<string | undefined>
  /** Whether the choice has an answer. A button has none. */
  isAnswered: boolean
}

type Later = { args: string; setting: string; expectTurns: (rig: Rig) => Promise<void> }

const LATER_CHOICES: Later[] = [
  { args: 'auto off', setting: AUTO_OFF, expectTurns: expectNeverCompacts },
  { args: 'auto 60', setting: autoOnAt(60), expectTurns: rig => expectCompactsFrom(rig, 60) },
]

const savedAt45 = createDisk()
const savedAsOff = createDisk()

test('session A is saved at 45%', async ($, on) => {
  const rig = await openRig({ $, on, disk: savedAt45, sessionId: SESSION_A })

  await turnAutoOn(rig, 45)

  expect(savedAt45.size, 'it was saved').toBeGreaterThan(0)
})

test('session A is saved as off, after 45%', async ($, on) => {
  const rig = await openRig({ $, on, disk: savedAsOff, sessionId: SESSION_A })
  await turnAutoOn(rig, 45)

  expect(await ask(rig, 'auto off')).toBe(AUTO_OFF)

  expect(savedAsOff.size, 'it was saved').toBeGreaterThan(0)
})

async function openNew(setup: Setup): Promise<Opened> {
  const rig = await openRig({ ...setup, sessionId: SESSION_A })
  holdReads(rig)

  return { rig }
}

/** A session that has already chosen `auto off`, and so has no threshold yet. */
async function openChosenOff(setup: Setup): Promise<Opened> {
  const rig = await openRig({ ...setup, sessionId: SESSION_A })
  expect(await ask(rig, 'auto off'), 'the choice before the wait').toBe(AUTO_OFF)
  holdReads(rig)

  return { rig }
}

/** Session A just after /resume, over what an earlier test `saved` for it. */
async function openResumed(setup: Setup, saved: Disk): Promise<Opened> {
  expect(saved.size, 'an earlier test saved session A').toBeGreaterThan(0)
  const rig = await openRig({ ...setup, disk: new Map(saved), sessionId: SESSION_B })
  holdReads(rig)
  await switchSession(rig, 'resume', SESSION_A)

  return { rig }
}

async function pressAutoOff({ band }: Opened): Promise<undefined> {
  if (band === undefined) {
    throw new Error('the test opened no band')
  }
  expect(await labelOf(band, 'auto'), 'what the button offers').toBe('Auto off')
  await press(band, 'auto')
}

const WAITING_CHOICES: Waiting[] = [
  { name: 'auto on in a new session', open: openNew, choose: ({ rig }) => ask(rig, 'auto on'), isAnswered: true },
  {
    name: 'auto on in a session that had chosen auto off',
    open: openChosenOff,
    choose: ({ rig }) => ask(rig, 'auto on'),
    isAnswered: true,
  },
  {
    name: 'auto on just after /resume of a session saved at 45%',
    open: setup => openResumed(setup, savedAt45),
    choose: ({ rig }) => ask(rig, 'auto on'),
    isAnswered: true,
  },
  {
    name: 'auto on just after /resume of a session saved as off',
    open: setup => openResumed(setup, savedAsOff),
    choose: ({ rig }) => ask(rig, 'auto on'),
    isAnswered: true,
  },
  ...SURFACES.map(surface => ({
    name: `the Auto off button on ${surface}`,
    open: async (setup: Setup) => {
      const rig = await openRig({ ...setup, sessionId: SESSION_A })
      const band = await mountBand(rig, surface)
      expect(await labelOf(band, 'auto'), 'before reads hang').toBe('Auto off')
      holdReads(rig)

      return { rig, band }
    },
    choose: pressAutoOff,
    isAnswered: false,
  })),
]

for (const { name, open, choose, isAnswered } of WAITING_CHOICES) {
  for (const { args, setting, expectTurns } of LATER_CHOICES) {
    describe(`${args}, chosen while ${name} waits`, () => {
      let left: Disk | undefined

      /** Makes the later choice while the earlier one waits, then ends the wait. */
      async function overtake(setup: Setup): Promise<Opened & { answer: string | undefined }> {
        const opened = await open(setup)
        const { rig } = opened
        const [waiting] = await startWaiting(rig, () => choose(opened))
        expect(await askAtOnce(rig, args)).toBe(setting)

        await releaseStore(rig)

        return { ...opened, answer: await during(rig, PATIENCE, waiting) }
      }

      test('stands when the wait ends', async ($, on) => {
        const { rig, band } = await overtake({ $, on })

        left = new Map(rig.disk)
        await expectSetting(rig, setting)
        await band?.unmount()
      })

      if (isAnswered) {
        test('is the setting that the earlier choice answers with', async ($, on) => {
          const { answer } = await overtake({ $, on })

          expect(answer).toBe(setting)
        })
      }

      test('decides whether the next turns compact', async ($, on) => {
        const { rig, band } = await overtake({ $, on })

        await expectTurns(rig)
        await band?.unmount()
      })

      test('is what a restarted session finds', async ($, on) => {
        expect(left, 'the test before this one reached the end of the wait').toBeDefined()
        const rig = await openRig({ $, on, disk: new Map(left), sessionId: SESSION_A })

        await expectSetting(rig, setting)
      })
    })
  }
}

/** Session A, saved at 45%, with an `auto on` that waits for a read which will fail once `failHeldReads` is called. */
async function waitForFailingRead(setup: Setup): Promise<{ rig: Rig; waiting: Promise<string | undefined>[] }> {
  const { rig } = await openResumed(setup, savedAt45)
  // A read that answers what stood when it was asked could not fail later.
  rig.readsAsOf = 'answer'

  return { rig, waiting: await startWaiting(rig, () => ask(rig, 'auto on')) }
}

async function failHeldReads(rig: Rig): Promise<void> {
  rig.isReadBroken = true
  await releaseStore(rig)
}

test('auto on turns it on at the default when the read it waits for fails', async ($, on) => {
  const { rig, waiting } = await waitForFailingRead({ $, on })

  await failHeldReads(rig)

  expect(await during(rig, PATIENCE, waiting[0]), 'not the saved 45%').toBe(autoOnAt(30))
})

test('auto off, chosen while auto on waits, stands when the read then fails', async ($, on) => {
  const { rig, waiting } = await waitForFailingRead({ $, on })
  expect(await askAtOnce(rig, 'auto off')).toBe(AUTO_OFF)

  await failHeldReads(rig)

  expect(await during(rig, PATIENCE, waiting[0]), 'the answer to the earlier choice').toBe(AUTO_OFF)
  await expectSetting(rig, AUTO_OFF)
  await expectNeverCompacts(rig)
})

// While nothing has been chosen after it, the label still offers to turn it on. Only another choice can bring up the
// label that turns it off.
test('the auto button turns off what auto 60 turned on while auto on waits', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)
  holdReads(rig)
  const [waiting] = await startWaiting(rig, () => ask(rig, 'auto on'))
  expect(await askAtOnce(rig, 'auto 60')).toBe(autoOnAt(60))
  expect(await labelOf(band, 'auto')).toBe('Auto 60%')
  expect(await finishesAtOnce(rig, press(band, 'auto')), 'the button returns at once').toBe(true)

  await releaseStore(rig)

  expect(await during(rig, PATIENCE, waiting), 'the answer to the earlier choice').toBe(AUTO_OFF)
  expect(await labelOf(band, 'auto')).toBe('Auto off')
  expect(await ask(rig, 'auto on'), 'the last threshold').toBe(autoOnAt(60))
  await band.unmount()
})

type Meanwhile = {
  name: string
  /** What happens during the wait. The context stands at 80% as each turn ends. */
  act: (rig: Rig) => Promise<void>
}

const NOT_CHOICES: Meanwhile[] = [
  { name: 'nothing happens', act: async () => undefined },
  {
    name: 'a turn starts',
    act: async rig => {
      await startTurn(rig)
    },
  },
  { name: 'a turn starts and completes', act: rig => runTurn(rig, 80) },
  {
    name: 'a turn completes and the next one starts',
    act: async rig => {
      await runTurn(rig, 80)
      await startTurn(rig)
    },
  },
]

for (const { name, act } of NOT_CHOICES) {
  test(`auto on still turns it on when ${name} during its wait`, async ($, on) => {
    const { rig } = await openNew({ $, on })
    const [waiting] = await startWaiting(rig, () => ask(rig, 'auto on'))
    await act(rig)
    await expectStillWaiting(rig, waiting)

    await releaseStore(rig)

    expect(await during(rig, PATIENCE, waiting)).toBe(autoOnAt(30))
    await expectSetting(rig, autoOnAt(30))
    expect(rig.compactTimes, 'turning it on does not compact').toHaveLength(0)
    await runTurn(rig, 80)
    expect(rig.compactTimes, 'the next turn to complete').toHaveLength(1)
  })
}

test('auto on acts on the turn that started during its wait and completes after it', async ($, on) => {
  const { rig } = await openNew({ $, on })
  const [waiting] = await startWaiting(rig, () => ask(rig, 'auto on'))
  const turnId = await startTurn(rig)
  await expectStillWaiting(rig, waiting)
  await releaseStore(rig)
  expect(await during(rig, PATIENCE, waiting)).toBe(autoOnAt(30))

  await measure(rig, { contextPercent: 80 })
  await $.turn.complete(turnEnd(turnId))
  await rig.clock.settle()

  expect(rig.compactTimes).toHaveLength(1)
})

test('auto on still sets this session when the band is turned off during its wait', async ($, on) => {
  const { rig } = await openNew({ $, on })
  const [waiting] = await startWaiting(rig, () => ask(rig, 'auto on'))
  expect(await askAtOnce(rig, 'off')).toBe('usage-meter is now off.')
  await expectStillWaiting(rig, waiting)

  await releaseStore(rig)

  expect(await during(rig, PATIENCE, waiting)).toBe(autoOnAt(30))
  expect(await ask(rig, 'status')).toBe('usage-meter is off. Automatic compaction is on at 30%.')
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'while the band is off').toHaveLength(0)
})

type SessionChange = {
  name: string
  /** Leaves session A, whose `auto on` is `waiting`. */
  act: (rig: Rig, waiting: Promise<unknown>) => Promise<void>
  settings: Record<typeof SESSION_A | typeof SESSION_B, string>
}

type Move = { reason: 'clear' | 'resume'; to: string }

/** Changes the session, and checks that the choice made before is still waiting. */
async function moveDuringWait(rig: Rig, waiting: Promise<unknown>, { reason, to }: Move): Promise<void> {
  await switchSession(rig, reason, to)
  await expectStillWaiting(rig, waiting)
}

const SESSION_CHANGES: SessionChange[] = [
  {
    name: 'nothing is chosen in the new session',
    act: (rig, waiting) => moveDuringWait(rig, waiting, { reason: 'clear', to: SESSION_B }),
    settings: { [SESSION_A]: autoOnAt(30), [SESSION_B]: AUTO_OFF },
  },
  {
    name: 'auto off is chosen in the new session',
    act: async (rig, waiting) => {
      await moveDuringWait(rig, waiting, { reason: 'clear', to: SESSION_B })
      expect(await askAtOnce(rig, 'auto off')).toBe(AUTO_OFF)
    },
    settings: { [SESSION_A]: autoOnAt(30), [SESSION_B]: AUTO_OFF },
  },
  {
    name: 'auto 60 is chosen in the new session',
    act: async (rig, waiting) => {
      await moveDuringWait(rig, waiting, { reason: 'clear', to: SESSION_B })
      expect(await askAtOnce(rig, 'auto 60')).toBe(autoOnAt(60))
    },
    settings: { [SESSION_A]: autoOnAt(30), [SESSION_B]: autoOnAt(60) },
  },
  {
    name: 'auto off is chosen back in the first session, after auto 60 in the new one',
    act: async (rig, waiting) => {
      await moveDuringWait(rig, waiting, { reason: 'clear', to: SESSION_B })
      expect(await askAtOnce(rig, 'auto 60')).toBe(autoOnAt(60))
      await moveDuringWait(rig, waiting, { reason: 'resume', to: SESSION_A })
      expect(await askAtOnce(rig, 'auto off')).toBe(AUTO_OFF)
    },
    settings: { [SESSION_A]: AUTO_OFF, [SESSION_B]: autoOnAt(60) },
  },
]

for (const { name, act, settings } of SESSION_CHANGES) {
  describe(`auto on waits while the session changes and ${name}`, () => {
    let left: Disk | undefined

    test('each session keeps its own setting', async ($, on) => {
      const { rig } = await openNew({ $, on })
      const [waiting] = await startWaiting(rig, () => ask(rig, 'auto on'))
      await act(rig, waiting)

      await releaseStore(rig)
      const answer = await during(rig, PATIENCE, waiting)

      left = new Map(rig.disk)
      await switchSession(rig, 'resume', SESSION_B)
      await expectSetting(rig, settings[SESSION_B])
      await switchSession(rig, 'resume', SESSION_A)
      await expectSetting(rig, settings[SESSION_A])
      expect(answer, 'the answer given for session A').toBe(settings[SESSION_A])
    })

    for (const sessionId of [SESSION_A, SESSION_B] as const) {
      test(`${sessionId} finds its own setting after a restart`, async ($, on) => {
        expect(left, 'the test before this one reached the end of the wait').toBeDefined()
        const rig = await openRig({ $, on, disk: new Map(left), sessionId })

        await expectSetting(rig, settings[sessionId])
      })
    }
  })
}

test('the auto button pressed while auto on waits turns it on, as its label offers', async ($, on) => {
  const rig = await openRig({ $, on })
  const band = await mountBand(rig)
  holdReads(rig)
  const [first] = await startWaiting(rig, () => ask(rig, 'auto on'))
  const second = pressAutoOff({ rig, band })
  leaveRunning(second)
  await expectStillWaiting(rig, second)

  await releaseStore(rig)

  await during(rig, PATIENCE, Promise.all([first, second]))
  expect(await labelOf(band, 'auto')).toBe('Auto 30%')
  await expectSetting(rig, autoOnAt(30))
  await band.unmount()
})

test('two auto on choices that both wait turn it on', async ($, on) => {
  const { rig } = await openNew({ $, on })
  const [first] = await startWaiting(rig, () => ask(rig, 'auto on'))
  const second = ask(rig, 'auto on')
  leaveRunning(second)
  await expectStillWaiting(rig, second)

  await releaseStore(rig)

  expect(await during(rig, PATIENCE, second), 'the later answer').toBe(autoOnAt(30))
  await during(rig, PATIENCE, first)
  await expectSetting(rig, autoOnAt(30))
  await expectCompactsFrom(rig, 30)
})

// The choice made last may itself wait, or find its threshold in the session. R25 does not say what the first `auto on`
// answers if its wait ends before that of the last, so its answer is not checked.
for (const { between, threshold } of [
  { between: ['auto off'], threshold: 30 },
  { between: ['auto 60', 'auto off'], threshold: 60 },
]) {
  test(`auto on after ${between.join(' and ')} stands while an earlier auto on waits`, async ($, on) => {
    const { rig } = await openNew({ $, on })
    const [first] = await startWaiting(rig, () => ask(rig, 'auto on'))
    for (const args of between) {
      await askAtOnce(rig, args)
    }
    const last = ask(rig, 'auto on')
    leaveRunning(last)

    await releaseStore(rig)

    expect(await during(rig, PATIENCE, last), 'the last answer').toBe(autoOnAt(threshold))
    await during(rig, PATIENCE, first)
    await expectSetting(rig, autoOnAt(threshold))
    await expectCompactsFrom(rig, threshold)
  })
}
