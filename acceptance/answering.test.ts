// Acceptance: R21-R24. Commands and buttons answer without waiting for a save, a session just resumed uses its own
// saved setting, the auto button does what its label offered, and a choice that could not be saved is saved later.
import { describe, expect, test } from 'claude-code/testing'

import {
  HOUR,
  MINUTE,
  SECOND,
  SESSION_A,
  SESSION_B,
  START,
  ask,
  changeFromOutside,
  createDisk,
  during,
  expectBandAbsent,
  finishesAtOnce,
  finishesWithin,
  labelOf,
  leaveRunning,
  mountBand,
  openRig,
  press,
  runTurn,
  switchSession,
  turnAutoOn,
} from './kit'
import type { Band, Disk, Rig, StoreChange } from './kit'

const AUTO_OFF = 'Automatic compaction is off.'
const READ_MS = 300
/** The longest that a drawing may take over a store whose reads work. */
const PATIENCE = SECOND
/** The time in which a choice that could not be saved is to be saved once the store works. */
const FEW_MINUTES = 5 * MINUTE

function autoOnAt(percent: number): string {
  return `Automatic compaction is on at ${percent}%.`
}

const SAVES = [
  {
    name: 'takes 5 s',
    delaySaves: (rig: Rig) => {
      rig.writeMs = 5 * SECOND
    },
  },
  {
    name: 'hangs',
    delaySaves: (rig: Rig) => {
      rig.isWriteHung = true
    },
  },
]

/** The answer to a command that must come without the clock moving. */
async function askAtOnce(rig: Rig, args: string): Promise<string | undefined> {
  const answer = ask(rig, args)
  leaveRunning(answer)
  expect(await finishesAtOnce(rig, answer), `"${args}" answers at once`).toBe(true)

  return answer
}

async function pressAtOnce(rig: Rig, band: Band, key: 'auto' | 'layout'): Promise<void> {
  const pressed = press(band, key)
  leaveRunning(pressed)
  expect(await finishesAtOnce(rig, pressed), `the ${key} button returns at once`).toBe(true)
}

for (const { name, delaySaves } of SAVES) {
  test(`auto on answers at once in a new session while saving the layout ${name}`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig)
    delaySaves(rig)
    await pressAtOnce(rig, band, 'layout')

    expect(await askAtOnce(rig, 'auto on')).toBe(autoOnAt(30))

    await runTurn(rig, 80)
    expect(rig.compactTimes, 'it has taken effect').toHaveLength(1)
  })

  test(`the auto button turns it on at once in a new session while saving the layout ${name}`, async ($, on) => {
    const rig = await openRig({ $, on })
    const band = await mountBand(rig)
    delaySaves(rig)
    await pressAtOnce(rig, band, 'layout')

    await pressAtOnce(rig, band, 'auto')

    expect(await during(rig, PATIENCE, labelOf(band, 'auto'))).toBe('Auto 30%')
  })

  test(`auto on answers at once after auto off, while saving that ${name}`, async ($, on) => {
    const rig = await openRig({ $, on })
    delaySaves(rig)
    expect(await askAtOnce(rig, 'auto off')).toBe(AUTO_OFF)

    expect(await askAtOnce(rig, 'auto on')).toBe(autoOnAt(30))

    await runTurn(rig, 80)
    expect(rig.compactTimes, 'it has taken effect').toHaveLength(1)
  })
}

// Two sessions cannot run in one test. The first test records what session A and the on/off command change in the
// store, and the tests after it start from those changes. They therefore run in order and cannot be run singly.
let savedAuto45: StoreChange[] = []
let savedAutoOff: StoreChange[] = []
let savedOff: StoreChange[] = []
let savedOn: StoreChange[] = []

test('session A saves its settings', async ($, on) => {
  const rig = await openRig({ $, on, now: START + HOUR, sessionId: SESSION_A })

  async function changesOf(args: string): Promise<StoreChange[]> {
    const before = rig.storeChanges.length
    await ask(rig, args)
    const changes = rig.storeChanges.slice(before)
    expect(changes.length, `"${args}" changed the store`).toBeGreaterThan(0)

    return changes
  }

  savedAuto45 = await changesOf('auto 45')
  savedAutoOff = await changesOf('auto off')
  savedOff = await changesOf('off')
  savedOn = await changesOf('on')
})

function expectRecorded(...recordings: StoreChange[][]): void {
  for (const changes of recordings) {
    expect(changes.length, 'the first test recorded the changes').toBeGreaterThan(0)
  }
}

describe('just after /resume of a session saved at 45%', () => {
  type Setup = Pick<Parameters<typeof openRig>[0], '$' | 'on'>

  /** Session B, over a store where session A is saved at 45%. */
  async function openOther({ $, on }: Setup): Promise<Rig> {
    expectRecorded(savedAuto45)
    const rig = await openRig({ $, on, sessionId: SESSION_B })
    changeFromOutside(rig, savedAuto45)

    return rig
  }

  test('status tells the saved setting, on which the next turn acts', async ($, on) => {
    const rig = await openOther({ $, on })
    await switchSession(rig, 'resume', SESSION_A)

    expect(await ask(rig, 'status')).toBe('usage-meter is on. Automatic compaction is on at 45%.')
    await runTurn(rig, 80)

    expect(rig.compactTimes).toHaveLength(1)
  })

  test('status waits for one slow read and no longer, while a save hangs', async ($, on) => {
    const rig = await openOther({ $, on })
    const band = await mountBand(rig)
    rig.isWriteHung = true
    leaveRunning(press(band, 'layout'))
    await rig.clock.settle()
    await band.unmount()
    rig.readMs = READ_MS
    await switchSession(rig, 'resume', SESSION_A)

    const status = ask(rig, 'status')
    leaveRunning(status)

    expect(await finishesWithin(rig, READ_MS, status), 'it answers within one read').toBe(true)
    expect(await status).toBe('usage-meter is on. Automatic compaction is on at 45%.')
  })

  test('auto on uses the saved threshold', async ($, on) => {
    const rig = await openOther({ $, on })
    await switchSession(rig, 'resume', SESSION_A)

    expect(await ask(rig, 'auto on')).toBe(autoOnAt(45))
  })

  test('status and auto on use Auto off and the default when the store cannot be read', async ($, on) => {
    const rig = await openOther({ $, on })
    rig.isReadBroken = true
    await switchSession(rig, 'resume', SESSION_A)

    expect(await ask(rig, 'status')).toBe('usage-meter is on. Automatic compaction is off.')
    expect(await ask(rig, 'auto on')).toBe(autoOnAt(30))
  })
})

test('the auto button turns it on at the default when the store cannot be read', async ($, on) => {
  const rig = await openRig({ $, on })
  rig.isReadBroken = true
  const band = await mountBand(rig)
  expect(await labelOf(band, 'auto')).toBe('Auto off')

  await press(band, 'auto')

  expect(await labelOf(band, 'auto')).toBe('Auto 30%')
  await band.unmount()
})

type LabelCase = {
  name: string
  /** Brings session A to a setting that the label may not show yet. */
  arrange: (rig: Rig) => Promise<void>
  sessionId: string
  before: () => StoreChange[]
}

const LABEL_CASES: LabelCase[] = [
  {
    name: 'just after /resume of a session saved at 45%, from one that has it off',
    sessionId: SESSION_B,
    before: () => savedAuto45,
    arrange: rig => switchSession(rig, 'resume', SESSION_A),
  },
  {
    name: 'just after /resume of a session saved as off, from one that has it on',
    sessionId: SESSION_B,
    before: () => [...savedAuto45, ...savedAutoOff],
    arrange: async rig => {
      await turnAutoOn(rig, 60)
      await switchSession(rig, 'resume', SESSION_A)
    },
  },
  {
    name: 'when the same session was turned on elsewhere',
    sessionId: SESSION_A,
    before: () => [...savedAuto45, ...savedAutoOff],
    arrange: async rig => changeFromOutside(rig, savedAuto45),
  },
  {
    name: 'when the same session was turned off elsewhere',
    sessionId: SESSION_A,
    before: () => savedAuto45,
    arrange: async rig => changeFromOutside(rig, savedAutoOff),
  },
]

for (const { name, arrange, sessionId, before } of LABEL_CASES) {
  describe(`the auto button does what its label offered ${name}`, () => {
    const disk: Disk = createDisk()
    let isTurnedOn: boolean | undefined

    test('in the session', async ($, on) => {
      expectRecorded(savedAuto45, savedAutoOff)
      const rig = await openRig({ $, on, disk, sessionId })
      changeFromOutside(rig, before())
      const band = await mountBand(rig)
      await arrange(rig)

      // The label may be brought up to date before the press, so what is offered is read and not assumed.
      const label = await labelOf(band, 'auto')
      expect(label, 'a label is drawn').toMatch(/^Auto (off|\d+%)$/)
      await press(band, 'auto')
      isTurnedOn = label === 'Auto off'

      expect((await labelOf(band, 'auto')) !== 'Auto off', `it was "${label}"; now it is on`).toBe(isTurnedOn)
      await runTurn(rig, 80)
      expect(rig.compactTimes, `it was "${label}"; the next turn`).toHaveLength(isTurnedOn ? 1 : 0)
      await band.unmount()
    })

    test('and after a restart', async ($, on) => {
      const rig = await openRig({ $, on, disk, sessionId: SESSION_A, now: START + 2 * HOUR })

      expect(isTurnedOn, 'the first test pressed the button').toBeDefined()
      expect(await ask(rig, 'status')).toBe(
        `usage-meter is on. Automatic compaction is ${isTurnedOn ? 'on at 45%' : 'off'}.`,
      )
    })
  })
}

describe('off that could not be saved, with a later on saved by another session', () => {
  const disk = createDisk()

  test('holds in its session, before and after the store works again', async ($, on) => {
    expectRecorded(savedOff, savedOn)
    const rig = await openRig({ $, on, disk, sessionId: SESSION_A })
    const band = await mountBand(rig)
    await turnAutoOn(rig, 30)
    rig.isWriteBroken = true
    expect(await ask(rig, 'off')).toBe('usage-meter is now off.')

    changeFromOutside(rig, [...savedOff, ...savedOn])
    await rig.clock.advance(2 * MINUTE)
    await expectBandAbsent(band)
    await runTurn(rig, 80)
    expect(rig.compactTimes, 'while it cannot be saved').toHaveLength(0)

    rig.isWriteBroken = false
    await rig.clock.advance(FEW_MINUTES)
    await expectBandAbsent(band)
    await runTurn(rig, 80)
    expect(rig.compactTimes, 'once the store works').toHaveLength(0)
    await band.unmount()
  })

  test('is what other sessions find once the store works again', async ($, on) => {
    const rig = await openRig({ $, on, disk, sessionId: SESSION_B, now: START + 2 * HOUR })

    expect(await ask(rig, 'status')).toBe('usage-meter is off. Automatic compaction is off.')
  })
})
