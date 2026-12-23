// Acceptance: R16 across a hot reload. The mod's modules start over while `$.state` and `$.store` stay, so a choice
// that could not be saved must not depend on the modules. A reload is a new test over the same two, so the tests of a
// group run in order and cannot be run singly.
import { describe, expect, test } from 'claude-code/testing'

import {
  MINUTE,
  START,
  ask,
  changeFromOutside,
  chooseAutoOff,
  createDisk,
  createHeldState,
  expand,
  expectBandAbsent,
  expectBandPresent,
  labelOf,
  letTheModReread,
  mountBand,
  openRig,
  press,
  runTurn,
  turnAutoOn,
} from './kit'
import type { Band, Rig, StoreChange } from './kit'

const RELOADED_AT = START + 10 * MINUTE

type Choice = {
  name: string
  /** Saves the value that the choice replaces. */
  prepare: (rig: Rig, band: Band) => Promise<void>
  choose: (rig: Rig, band: Band) => Promise<void>
  expectHeld: (rig: Rig, band: Band) => Promise<void>
}

async function expectAutoOff(rig: Rig, band: Band): Promise<void> {
  expect(await labelOf(band, 'auto')).toBe('Auto off')
  await runTurn(rig, 80)
  expect(rig.compactTimes, 'no turn compacts').toHaveLength(0)
}

const CHOICES: Choice[] = [
  {
    name: 'off',
    prepare: async rig => {
      await turnAutoOn(rig, 30)
      await ask(rig, 'on')
    },
    choose: async rig => {
      expect(await ask(rig, 'off')).toBe('usage-meter is now off.')
    },
    expectHeld: async (rig, band) => {
      await expectBandAbsent(band)
      expect(await ask(rig, 'status')).toBe('usage-meter is off. Automatic compaction is on at 30%.')
      await runTurn(rig, 80)
      expect(rig.compactTimes, 'no turn compacts').toHaveLength(0)
    },
  },
  {
    name: 'on',
    prepare: async rig => {
      await ask(rig, 'off')
    },
    choose: async rig => {
      expect(await ask(rig, 'on')).toBe('usage-meter is now on.')
    },
    expectHeld: async (_, band) => {
      await expectBandPresent(band)
    },
  },
  {
    name: 'the expanded layout',
    prepare: async (_, band) => {
      await expand(band)
      await press(band, 'layout')
    },
    choose: (_, band) => press(band, 'layout'),
    expectHeld: async (_, band) => {
      expect(await labelOf(band, 'layout')).toBe('Collapse')
    },
  },
  {
    name: 'the collapsed layout',
    prepare: (_, band) => expand(band),
    choose: (_, band) => press(band, 'layout'),
    expectHeld: async (_, band) => {
      expect(await labelOf(band, 'layout')).toBe('Expand')
    },
  },
  { name: 'auto off', prepare: rig => turnAutoOn(rig, 30), choose: chooseAutoOff, expectHeld: expectAutoOff },
  {
    name: 'the auto button turned off',
    prepare: rig => turnAutoOn(rig, 30),
    choose: (_, band) => press(band, 'auto'),
    expectHeld: expectAutoOff,
  },
  {
    name: 'auto 60',
    prepare: rig => turnAutoOn(rig, 45),
    choose: rig => turnAutoOn(rig, 60),
    expectHeld: async (rig, band) => {
      expect(await labelOf(band, 'auto')).toBe('Auto 60%')
      await runTurn(rig, 59)
      expect(rig.compactTimes, 'one point below').toHaveLength(0)
      await runTurn(rig, 60)
      expect(rig.compactTimes, 'at the threshold').toHaveLength(1)
    },
  },
]

for (const { name, prepare, choose, expectHeld } of CHOICES) {
  describe(`${name}, which could not be saved`, () => {
    const disk = createDisk()
    const state = createHeldState()

    test('holds before the reload', async ($, on) => {
      const rig = await openRig({ $, on, disk, state })
      const band = await mountBand(rig)
      await prepare(rig, band)
      rig.isWriteBroken = true

      await choose(rig, band)

      await expectHeld(rig, band)
      await band.unmount()
    })

    test('holds after the reload, while the store still refuses writes', async ($, on) => {
      const rig = await openRig({ $, on, disk: new Map(disk), state: new Map(state), now: RELOADED_AT })
      rig.isWriteBroken = true
      const band = await mountBand(rig)

      await letTheModReread(rig)

      expect(state.size, 'the mod kept something in $.state').toBeGreaterThan(0)
      await expectHeld(rig, band)
      await band.unmount()
    })

    test('holds after the reload, once the store works again', async ($, on) => {
      const rig = await openRig({ $, on, disk, state, now: RELOADED_AT })
      const band = await mountBand(rig)

      await letTheModReread(rig)

      await expectHeld(rig, band)
      await band.unmount()
    })
  })
}

describe('off that was saved', () => {
  const disk = createDisk()
  const state = createHeldState()
  let savedOn: StoreChange[] = []

  test('another session turns it on', async ($, on) => {
    const rig = await openRig({ $, on })
    await ask(rig, 'off')
    const before = rig.storeChanges.length
    await ask(rig, 'on')
    savedOn = rig.storeChanges.slice(before)

    expect(savedOn.length, '"on" changed the store').toBeGreaterThan(0)
  })

  test('is off before the reload', async ($, on) => {
    const rig = await openRig({ $, on, disk, state })
    const band = await mountBand(rig)
    await ask(rig, 'off')

    await expectBandAbsent(band)
    await band.unmount()
  })

  test('is off after the reload, and gives way to on in another session', async ($, on) => {
    const rig = await openRig({ $, on, disk, state, now: RELOADED_AT })
    const band = await mountBand(rig)
    await expectBandAbsent(band)

    changeFromOutside(rig, savedOn)
    await rig.clock.advance(2 * MINUTE)

    await expectBandPresent(band)
    await band.unmount()
  })
})
