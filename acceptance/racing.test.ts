// Acceptance: M1, M3, P4, B5 and R16-R17 over a slow store. The last choice holds from the moment it is answered,
// whatever a refresh reads meanwhile and in whatever order the saves finish.
import { describe, expect, test } from 'claude-code/testing'

import {
  MINUTE,
  SECOND,
  SESSION_A,
  SESSION_B,
  START,
  ask,
  beginRig,
  chooseAutoOff,
  createDisk,
  during,
  expectBandAbsent,
  expectBandPresent,
  labelOf,
  letTheModReread,
  mountBand,
  openRig,
  press,
  startTurn,
  switchSession,
  turnAutoOn,
  turnEnd,
} from './kit'
import type { Band, Rig, RigSetup } from './kit'

const READ_MS = 300
const STEP = 100
/** Long enough for a drawing or a command that waits for the slow store. */
const PATIENCE = 10 * SECOND

type Change = (rig: Rig, band: Band) => Promise<unknown>

function command(args: string): Change {
  return rig => ask(rig, args)
}

const pressLayout: Change = (_, band) => press(band, 'layout')

describe('a turn that completes 100 ms after the change, with slow reads', () => {
  const disk = createDisk()

  /** The session comes back after a restart, and there is time to read its saved setting. */
  async function restart(setup: RigSetup): Promise<Rig> {
    const { rig, started } = beginRig({ ...setup, disk: new Map(disk), sessionId: SESSION_A, readMs: READ_MS })
    await during(rig, PATIENCE, started)
    await rig.clock.advance(PATIENCE)

    return rig
  }

  /** The turn ends at 80% context while `change` is still being answered. Reads take `turnReadMs` from then on. */
  async function completeDuring(rig: Rig, turnReadMs: number, change: () => Promise<unknown>): Promise<void> {
    rig.contextPercent = 80
    const turnId = await startTurn(rig)
    const changed = change()
    await rig.clock.advance(STEP)
    rig.readMs = turnReadMs
    const completed = rig.$.turn.complete(turnEnd(turnId))
    await rig.clock.advance(MINUTE)
    await Promise.all([changed, completed])
  }

  test('the session turns automatic compaction on', async ($, on) => {
    const rig = await openRig({ $, on, disk, sessionId: SESSION_A })

    await turnAutoOn(rig, 30)
  })

  for (const { reads, turnReadMs } of [
    { reads: 'slow reads throughout', turnReadMs: READ_MS },
    { reads: 'quick reads for the turn', turnReadMs: 0 },
  ]) {
    test(`compacts once when nothing is changed, with ${reads}`, async ($, on) => {
      const rig = await restart({ $, on })

      await completeDuring(rig, turnReadMs, async () => undefined)

      expect(rig.compactTimes).toHaveLength(1)
    })

    for (const args of ['auto off', 'off']) {
      test(`does not compact after ${args} in a restarted session, with ${reads}`, async ($, on) => {
        const rig = await restart({ $, on })

        await completeDuring(rig, turnReadMs, () => ask(rig, args))

        expect(rig.compactTimes).toHaveLength(0)
      })

      test(`does not compact after ${args} right after /resume, with ${reads}`, async ($, on) => {
        const rig = await openRig({ $, on, disk: new Map(disk), sessionId: SESSION_B })
        rig.readMs = READ_MS
        await switchSession(rig, 'resume', SESSION_A)

        await completeDuring(rig, turnReadMs, () => ask(rig, args))

        expect(rig.compactTimes).toHaveLength(0)
      })
    }

    // The harness's clock does not move past a redraw that waits for the store, so the band is drawn while it is quick.
    test(`does not compact after the auto button in a restarted session, with ${reads}`, async ($, on) => {
      const rig = await openRig({ $, on, disk: new Map(disk), sessionId: SESSION_A })
      const band = await mountBand(rig)
      expect(await labelOf(band, 'auto')).toBe('Auto 30%')

      await completeDuring(rig, turnReadMs, () => {
        rig.readMs = READ_MS

        return press(band, 'auto')
      })

      expect(rig.compactTimes).toHaveLength(0)
      await band.unmount()
    })
  }
})

type Setting = {
  name: string
  prepare: Change
  change: Change
  expectChosen: (band: Band) => Promise<void>
  status?: string
}

const SETTINGS: Setting[] = [
  {
    name: 'off',
    prepare: command('on'),
    change: command('off'),
    expectChosen: expectBandAbsent,
    status: 'usage-meter is off. Automatic compaction is off.',
  },
  {
    name: 'on',
    prepare: command('off'),
    change: command('on'),
    expectChosen: expectBandPresent,
    status: 'usage-meter is on. Automatic compaction is off.',
  },
  {
    name: 'the layout',
    prepare: async () => undefined,
    change: pressLayout,
    expectChosen: async band => expect(await labelOf(band, 'layout')).toBe('Collapse'),
  },
  {
    name: 'auto off',
    prepare: command('auto 45'),
    change: command('auto off'),
    expectChosen: async band => expect(await labelOf(band, 'auto')).toBe('Auto off'),
    status: 'usage-meter is on. Automatic compaction is off.',
  },
]

type Timing = Pick<Rig, 'readMs' | 'writeMs' | 'readsAsOf'> & {
  name: string
  /** When the choice is made, from the minute at which the refresh is due. */
  offsets: number[]
}

const TIMINGS: Timing[] = [
  {
    name: 'a save slower than a read',
    readMs: READ_MS,
    writeMs: SECOND,
    readsAsOf: 'answer',
    offsets: [-1_200, -800, -400, -100, 0, 100, 200],
  },
  {
    name: 'a read slower than a save',
    readMs: SECOND,
    writeMs: STEP,
    readsAsOf: 'ask',
    offsets: [-1_050, -50, 100, 500, 850],
  },
]

/** Runs `change` to its answer, then checks it at every step until any read or save of that time is long over. */
async function expectHoldsThroughout(rig: Rig, band: Band, { change, expectChosen }: Setting): Promise<void> {
  await during(rig, PATIENCE, change(rig, band))

  const end = rig.clock.now() + 3 * SECOND
  while (rig.clock.now() < end) {
    await during(rig, PATIENCE, expectChosen(band))
    await rig.clock.advance(STEP)
  }
}

for (const { name: timingName, offsets, ...timing } of TIMINGS) {
  for (const setting of SETTINGS) {
    for (const offset of offsets) {
      test(`${setting.name} chosen ${offset} ms from the refresh holds, with ${timingName}`, async ($, on) => {
        const rig = await openRig({ $, on })
        const band = await mountBand(rig)
        await chooseAutoOff(rig)
        await setting.prepare(rig, band)
        Object.assign(rig, timing)
        await rig.clock.set(START + MINUTE + offset)

        await expectHoldsThroughout(rig, band, setting)

        if (setting.status !== undefined) {
          expect(await during(rig, PATIENCE, ask(rig, 'status'))).toBe(setting.status)
        }
        await band.unmount()
      })
    }
  }
}

type Pair = {
  name: string
  prepare: Change
  first: Change
  second: Change
  /** What the band shows once the second is chosen. */
  look: (band: Band) => Promise<string | undefined>
  /** What it must show, given what it showed as the second was chosen. */
  expected: (before: string | undefined) => string
}

/** Whether the band is drawn, by its Compact button. */
async function lookAtSwitch(band: Band): Promise<string> {
  return (await labelOf(band, 'compact')) === undefined ? 'hidden' : 'shown'
}

const PAIRS: Pair[] = [
  {
    name: 'off, then on',
    prepare: command('on'),
    first: command('off'),
    second: command('on'),
    look: lookAtSwitch,
    expected: () => 'shown',
  },
  {
    name: 'on, then off',
    prepare: command('off'),
    first: command('on'),
    second: command('off'),
    look: lookAtSwitch,
    expected: () => 'hidden',
  },
  {
    name: 'the layout button twice',
    prepare: async () => undefined,
    first: pressLayout,
    second: pressLayout,
    look: band => labelOf(band, 'layout'),
    expected: before => (before === 'Expand' ? 'Collapse' : 'Expand'),
  },
  {
    name: 'auto 45, then auto 60',
    prepare: command('auto off'),
    first: command('auto 45'),
    second: command('auto 60'),
    look: band => labelOf(band, 'auto'),
    expected: () => 'Auto 60%',
  },
  {
    name: 'auto 45, then auto off',
    prepare: command('auto 30'),
    first: command('auto 45'),
    second: command('auto off'),
    look: band => labelOf(band, 'auto'),
    expected: () => 'Auto off',
  },
]

for (const { name, prepare, first, second, look, expected } of PAIRS) {
  describe(`${name}, the first save slower than the second`, () => {
    const disk = createDisk()
    let chosen: string | undefined

    test('shows the second', async ($, on) => {
      const rig = await openRig({ $, on, disk })
      const band = await mountBand(rig)
      await chooseAutoOff(rig)
      await prepare(rig, band)
      rig.nextWriteMs = [3 * SECOND, STEP]

      const firstChange = first(rig, band)
      await rig.clock.advance(STEP)
      chosen = expected(await during(rig, SECOND, look(band)))
      const secondChange = second(rig, band)
      await rig.clock.advance(10 * SECOND)
      await Promise.all([firstChange, secondChange])

      expect(await look(band), 'once both are saved').toBe(chosen)
      await letTheModReread(rig)
      expect(await look(band), 'after a refresh').toBe(chosen)
      await band.unmount()
    })

    test('saved the second', async ($, on) => {
      const rig = await openRig({ $, on, disk, now: START + 10 * MINUTE })
      const band = await mountBand(rig)

      expect(chosen, 'the first test ran').toBeDefined()
      expect(await look(band), 'after a restart').toBe(chosen)
      await band.unmount()
    })
  })
}
