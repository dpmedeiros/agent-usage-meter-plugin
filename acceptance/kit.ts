// Test-only support for the usage-meter acceptance suite. It stands in for the engine beneath the mod (usage figures,
// the store, the clock, compaction, the turn loop) and records what reached each stand-in. It holds no behaviour of
// the mod, so a test observes the mod only through what the engine receives and what is drawn.
import { expect, mock } from 'claude-code/testing'
import type { Engine, MockClock } from 'claude-code/testing'
import type {
  CommandRunInput,
  On,
  OpEventResult,
  PromptSubmitInput,
  SessionCompactInput,
  SessionCompactResult,
  SessionMessage,
  SessionRateLimit,
  SessionUsage,
  TurnCompleteInput,
  TurnCompleteReason,
  TurnStartInput,
  TurnStepChunk,
  TurnStepInput,
  TurnStepResult,
  UsageUnit,
} from 'claude-code'

export const PLUGIN = 'usage-meter'
export const SURFACES = ['terminal', 'desktop'] as const
export const SECOND = 1_000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
export const START = Date.UTC(2026, 2, 2, 12)
export const SESSION_A = 'session-a'
export const SESSION_B = 'session-b'
export const ENGINE_ANSWER = 'engine answer'
export const SUMMARY: SessionMessage = { role: 'user', text: 'summary of the conversation', toolUses: [] }

const PERSON = { kind: 'composer' } as const
const PRESENTATION = { isFullscreen: false, columns: 80 } as const
const CONTEXT_WINDOW = 200_000
const LOOK_STEP = 50
const SETTLE_ROUNDS = 10
const BAND_PROPS = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 10,
  bodyColumns: 120,
  scroll: { offset: 0, bodyRows: 10 },
  view: {},
} as const

export type Surface = (typeof SURFACES)[number]
export type ButtonKey = 'compact' | 'auto' | 'layout'

/**
 * What the engine does with the mod's `$.session.compact()`. `refuses` rejects, as while a turn runs. `takes` finishes
 * only when the test moves the clock that far.
 */
export type CompactBehavior =
  | { kind: 'compacts' }
  | { kind: 'refuses' }
  | { kind: 'skips'; reason: string }
  | { kind: 'takes'; ms: number }

type StoredEntry = { value: unknown; version: number }

/** A change that landed in `$.store`. A deletion has no `entry`. */
export type StoreChange = { key: string; entry?: { value: unknown } }

/** What `$.store` keeps between sessions. Hand one disk to several rigs, one test each, to restart over it. */
export type Disk = Map<string, StoredEntry>

export function createDisk(): Disk {
  return new Map()
}

/**
 * What `$.state` keeps for the session. Hand one to two rigs, one test each, together with their disk, to reload the
 * mod: each test loads the mod's modules afresh, and `$.state` and `$.store` outlive that as they do in a session.
 */
export type HeldState = Map<string, unknown>

export function createHeldState(): HeldState {
  return new Map()
}

/** What the stand-ins hold and have recorded. A test sets the first group and reads the second. */
export type Rig = {
  $: Engine
  clock: MockClock
  disk: Disk
  sessionId: string
  limits: SessionRateLimit[]
  contextPercent: number | undefined
  compact: CompactBehavior
  /** The context figure once a compaction ends: none until the next response, as in a session, or left as it was. */
  contextAfterCompact: 'none' | 'unchanged' | number
  /** Reads and writes both reject. The next two break one side only. */
  isStoreBroken: boolean
  isReadBroken: boolean
  isWriteBroken: boolean
  /** How long the store takes to answer. A write lands when it answers. */
  readMs: number
  writeMs: number
  /** Delays for the next writes, one each, before `writeMs` applies again. */
  nextWriteMs: number[]
  /** Whether a slow read answers what stood when it was asked, or what stands as it answers. */
  readsAsOf: 'ask' | 'answer'
  /** Reads or writes asked for while this is set never answer, unless the test calls `releaseStore`. */
  isReadHung: boolean
  isWriteHung: boolean
  /** Lets go each read and write that hangs, in the order they were asked for. */
  hanging: (() => void)[]
  isUsageBroken: boolean

  storeChanges: StoreChange[]
  /** When each compaction the mod asked for reached the engine. */
  compactTimes: number[]
  compactions: SessionCompactInput[]
  toasts: string[]
  commandNames: string[]
  engineCommands: CommandRunInput[]
  forbiddenCalls: string[]
  submits: PromptSubmitInput[]
  starts: TurnStartInput[]
  steps: TurnStepInput[]
  completes: TurnCompleteInput[]
  turnCount: number
}

export type RigSetup = {
  $: Engine
  on: On
  disk?: Disk
  now?: number
  sessionId?: string
  isStoreBroken?: boolean
  isUsageBroken?: boolean
  readMs?: number
  /** The store neither reads nor writes, from before the session starts. */
  isStoreHung?: boolean
  /** Given when the test reloads the mod. Without it `$.state` starts empty, as in a new process. */
  state?: HeldState
}

function createRig(setup: RigSetup): Rig {
  const { $, on, disk = createDisk(), now = START, sessionId = SESSION_A } = setup
  const rig: Rig = {
    $,
    clock: mock.clock(on, { now }),
    disk,
    sessionId,
    limits: [],
    contextPercent: undefined,
    compact: { kind: 'compacts' },
    contextAfterCompact: 'unchanged',
    isStoreBroken: setup.isStoreBroken ?? false,
    isReadBroken: false,
    isWriteBroken: false,
    readMs: setup.readMs ?? 0,
    writeMs: 0,
    nextWriteMs: [],
    readsAsOf: 'answer',
    isReadHung: setup.isStoreHung ?? false,
    isWriteHung: setup.isStoreHung ?? false,
    hanging: [],
    isUsageBroken: setup.isUsageBroken ?? false,
    storeChanges: [],
    compactTimes: [],
    compactions: [],
    toasts: [],
    commandNames: [],
    engineCommands: [],
    forbiddenCalls: [],
    submits: [],
    starts: [],
    steps: [],
    completes: [],
    turnCount: 0,
  }

  registerStore(rig, on)
  if (setup.state !== undefined) {
    registerState(setup.state, on)
  }
  registerSession(rig, on)
  registerTurns(rig, on)
  registerUi(rig, on)
  registerForbidden(rig, on)

  return rig
}

function registerStore(rig: Rig, on: On): void {
  on('store.get', (_, e) => answerRead(rig, () => readEntry(rig, e.key, e.isVersioned === true)))
  on('store.keys', () =>
    answerRead(rig, () => (failsReads(rig) ? { deny: 'the disk is gone' } : { value: [...rig.disk.keys()] })),
  )
  on('store.set', async (_, e) => {
    await waitToWrite(rig)

    return writeEntry(rig, e)
  })
  on('store.delete', async (_, e) => {
    await waitToWrite(rig)

    return deleteEntry(rig, e)
  })
}

async function answerRead<T>(rig: Rig, read: () => T): Promise<T> {
  const asked = read()
  const { readsAsOf } = rig
  await (rig.isReadHung ? hang(rig) : delay(rig, rig.readMs))

  return readsAsOf === 'ask' ? asked : read()
}

async function waitToWrite(rig: Rig): Promise<void> {
  const ms = rig.nextWriteMs.shift() ?? rig.writeMs
  await (rig.isWriteHung ? hang(rig) : delay(rig, ms))
}

function hang(rig: Rig): Promise<void> {
  return new Promise(resolve => rig.hanging.push(resolve))
}

/** The store works again and answers what it was asked while it hung. */
export async function releaseStore(rig: Rig): Promise<void> {
  rig.isReadHung = false
  rig.isWriteHung = false
  for (const release of rig.hanging.splice(0)) {
    release()
    await rig.clock.settle()
  }
}

/** The store works again, and what it was asked while it hung is never answered. */
export function replaceStore(rig: Rig): void {
  rig.isReadHung = false
  rig.isWriteHung = false
}

async function delay(rig: Rig, ms: number): Promise<void> {
  if (ms > 0) {
    await rig.clock.sleep(ms)
  }
}

type StateKey = { key: string; id?: string }

/**
 * Starts the mod's `$.state` from `held` and keeps `held` up to date. The harness lets no test write that state, so a
 * value held from before stands at version 0 until the mod writes it, where a session would give its real version.
 */
function registerState(held: HeldState, on: On): void {
  function nameOf({ key, id }: StateKey): string {
    return JSON.stringify([key, id])
  }

  on('state.get', async (_, e, next) => {
    const beneath = await next(e)
    const isWritten = beneath.value !== undefined && beneath.value.version > 0
    if (e.plugin !== PLUGIN || isWritten || !held.has(nameOf(e))) {
      return beneath
    }

    return { value: { value: held.get(nameOf(e)), version: 0 } }
  })
  on('state.set', async (_, e, next) => {
    const result = await next(e)
    if (result.value?.isSet === true) {
      held.set(nameOf(e), JSON.parse(JSON.stringify(e.value)))
    }

    return result
  })
}

function failsReads(rig: Rig): boolean {
  return rig.isStoreBroken || rig.isReadBroken
}

function failsWrites(rig: Rig): boolean {
  return rig.isStoreBroken || rig.isWriteBroken
}

/** Another session over the same store makes `changes`, which this session is not told of. */
export function changeFromOutside(rig: Rig, changes: StoreChange[]): void {
  for (const change of changes) {
    applyChange(rig.disk, change)
  }
}

function applyChange(disk: Disk, { key, entry }: StoreChange): void {
  if (entry === undefined) {
    disk.delete(key)
    return
  }

  disk.set(key, { value: entry.value, version: (disk.get(key)?.version ?? 0) + 1 })
}

function readEntry(rig: Rig, key: string, isVersioned: boolean): OpEventResult<'store.get'> {
  if (failsReads(rig)) {
    return { deny: 'the disk is gone' }
  }

  const entry = rig.disk.get(key)

  return isVersioned ? { value: entry?.value, version: entry?.version ?? 0 } : { value: entry?.value }
}

type EntryWrite = { key: string; value: unknown; ifVersion?: number }

function writeEntry(rig: Rig, { key, value, ifVersion }: EntryWrite): OpEventResult<'store.set'> {
  if (failsWrites(rig)) {
    return { deny: 'the disk is gone' }
  }

  const version = rig.disk.get(key)?.version ?? 0
  if (ifVersion !== undefined && ifVersion !== version) {
    return { value: { isSet: false, version } }
  }

  recordChange(rig, { key, entry: { value: JSON.parse(JSON.stringify(value)) } })

  return { value: ifVersion === undefined ? undefined : { isSet: true, version: version + 1 } }
}

function deleteEntry(rig: Rig, { key, ifVersion }: Omit<EntryWrite, 'value'>): OpEventResult<'store.delete'> {
  if (failsWrites(rig)) {
    return { deny: 'the disk is gone' }
  }

  const version = rig.disk.get(key)?.version ?? 0
  if (ifVersion !== undefined && ifVersion !== version) {
    return { value: { isDeleted: false, version } }
  }

  recordChange(rig, { key })

  return { value: ifVersion === undefined ? undefined : { isDeleted: true, version: 0 } }
}

function recordChange(rig: Rig, change: StoreChange): void {
  applyChange(rig.disk, change)
  rig.storeChanges.push(change)
}

function registerSession(rig: Rig, on: On): void {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.id', () => ({ value: rig.sessionId }))
  on('session.usage', () => (rig.isUsageBroken ? { deny: 'no usage figures' } : { value: usageOf(rig) }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.waitUntil', () => ({ value: undefined }))
  on('session.compact', (_, e) => answerCompact(rig, e))
}

function usageOf(rig: Rig): SessionUsage {
  const context =
    rig.contextPercent === undefined
      ? { window: CONTEXT_WINDOW }
      : { window: CONTEXT_WINDOW, percent: rig.contextPercent, tokens: (CONTEXT_WINDOW * rig.contextPercent) / 100 }

  return { startedAt: START, context, rateLimits: [...rig.limits] }
}

async function answerCompact(rig: Rig, e: SessionCompactInput): Promise<SessionCompactResult> {
  rig.compactions.push(e)
  // The test harness leaves `trigger` out of the mod's own calls, where a session has 'plugin'. Tests always name one.
  if (e.trigger === undefined || e.trigger === 'plugin') {
    rig.compactTimes.push(rig.clock.now())
  }

  switch (rig.compact.kind) {
    case 'refuses':
      throw new Error('a turn is running')
    case 'skips':
      return { skip: rig.compact.reason }
    case 'takes':
      await rig.clock.sleep(rig.compact.ms)
      return finishCompact(rig)
    case 'compacts':
      return finishCompact(rig)
  }
}

function finishCompact(rig: Rig): SessionCompactResult {
  if (rig.contextAfterCompact !== 'unchanged') {
    rig.contextPercent = rig.contextAfterCompact === 'none' ? undefined : rig.contextAfterCompact
  }

  return { messages: [SUMMARY] }
}

function registerTurns(rig: Rig, on: On): void {
  on('prompt.submit', (_, e) => {
    rig.submits.push(e)

    return { text: e.text, context: e.context }
  })
  on('turn.start', (_, e) => {
    rig.starts.push(e)

    return { turnId: e.turnId }
  })
  on('turn.step', async function* (_, e) {
    return yield* engineStep(rig, e)
  })
  on('turn.complete', (_, e) => {
    rig.completes.push(e)

    return { text: `engine closed ${e.turnId}` }
  })
}

async function* engineStep(rig: Rig, e: TurnStepInput): AsyncGenerator<TurnStepChunk, TurnStepResult> {
  rig.steps.push(e)
  yield { kind: 'text', index: 0, text: ENGINE_ANSWER }

  return {
    turnId: e.turnId,
    index: e.index,
    answer: ENGINE_ANSWER,
    toolUses: [],
    stopReason: 'end_turn',
    usage: null,
  }
}

function registerUi(rig: Rig, on: On): void {
  on('command.register', (_, e) => {
    rig.commandNames.push(e.name)

    return { value: { command: e.name } }
  })
  on('command.run', (_, e) => {
    rig.engineCommands.push(e)

    return { text: `ENGINE ${e.command}` }
  })
  on('ui.toast', (_, e) => {
    rig.toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.log', () => ({ value: undefined }))
}

/** C1 and C2: the network, processes, files, models and the conversation. Each use is recorded and refused. */
function registerForbidden(rig: Rig, on: On): void {
  function refuse(name: string): { deny: string } {
    rig.forbiddenCalls.push(name)

    return { deny: `${name} is not available to this mod` }
  }

  on('http.fetch', () => refuse('http.fetch'))
  on('process.run', () => refuse('process.run'))
  on('process.open', () => refuse('process.open'))
  on('process.spawn', async function* () {
    rig.forbiddenCalls.push('process.spawn')
    throw new Error('process.spawn is not available to this mod')
  })
  on('fs.read', () => refuse('fs.read'))
  on('fs.write', () => refuse('fs.write'))
  on('fs.list', () => refuse('fs.list'))
  on('fs.exists', () => refuse('fs.exists'))
  on('fs.stat', () => refuse('fs.stat'))
  on('fs.ancestors', () => refuse('fs.ancestors'))
  on('model.complete', () => refuse('model.complete'))
  on('model.classify', () => refuse('model.classify'))
  on('model.fork', () => refuse('model.fork'))
  on('session.messages', () => refuse('session.messages'))
  on('prompt.read', () => refuse('prompt.read'))
}

/** A rig whose session has started, with any work the mod began at the start finished. */
export async function openRig(setup: RigSetup): Promise<Rig> {
  const { rig, started } = beginRig(setup)
  await started
  await rig.clock.settle()

  return rig
}

/** A rig whose session is starting, for a store too slow to wait for. */
export function beginRig(setup: RigSetup): { rig: Rig; started: Promise<unknown> } {
  const rig = createRig(setup)

  return { rig, started: rig.$.session.start({ cwd: '/', surface: 'terminal', isInteractive: true }) }
}

/**
 * `/clear` or `/resume`: the process goes on under another session ID. The engine raises no `session.start`, and has no
 * context figure until the next response.
 */
export async function switchSession(rig: Rig, reason: 'clear' | 'resume', sessionId: string): Promise<void> {
  const ending = rig.sessionId
  await rig.$.session.end({ reason, sessionId: ending, resume: { id: ending } })
  rig.sessionId = sessionId
  rig.contextPercent = undefined
  await rig.clock.settle()
}

export type LimitSpec = { percentUsed: number; resetsIn: number }

export function limit(rig: Rig, kind: string, { percentUsed, resetsIn }: LimitSpec): SessionRateLimit {
  return { kind, percentUsed, resetsAt: new Date(rig.clock.now() + resetsIn).toISOString() }
}

export type Figures = { limits?: SessionRateLimit[]; contextPercent?: number }

/**
 * The engine measures the session: `$.session.usage()` answers the new figures and `session.measure` carries every
 * figure, with `changed` naming only the units given here.
 */
export async function measure(rig: Rig, figures: Figures): Promise<void> {
  const changed: UsageUnit[] = []
  if (figures.limits !== undefined) {
    rig.limits = figures.limits
    changed.push('rateLimits')
  }
  if (figures.contextPercent !== undefined) {
    rig.contextPercent = figures.contextPercent
    changed.push('context')
  }

  const { context, rateLimits } = usageOf(rig)
  await rig.$.session.measure({ context, rateLimits, changed })
  await rig.clock.settle()
}

export function turnEnd(turnId: string, agentId?: string): TurnCompleteInput {
  const end = { answer: 'done', durationMs: 5, isAborted: false, turnId, reason: 'answer' } as const

  return agentId === undefined ? end : { ...end, agentId }
}

/** How the engine closes a main-conversation turn that ended for `reason`. */
export function turnEndFor(turnId: string, reason: TurnCompleteReason): TurnCompleteInput {
  const fields = { answer: '', durationMs: 5, isAborted: reason === 'aborted', turnId }

  return reason === 'refusal'
    ? { ...fields, reason, refusal: { category: null, explanation: null } }
    : { ...fields, reason }
}

export async function startTurn(rig: Rig): Promise<string> {
  rig.turnCount += 1
  const turnId = `turn-${rig.turnCount}`
  await rig.$.prompt.submit({ text: 'Rename the helper', wait: false, origin: PERSON })
  await rig.$.turn.start({ text: 'Rename the helper', turnId })
  await rig.clock.settle()

  return turnId
}

/** A whole main-conversation turn that ends with the context at `contextPercent`, measured as it ends. */
export async function runTurn(rig: Rig, contextPercent: number): Promise<void> {
  const turnId = await startTurn(rig)
  await measure(rig, { contextPercent })
  await rig.$.turn.complete(turnEnd(turnId))
  await rig.clock.settle()
}

export type CommandLine = { command: string; args: string }

export async function runCommand(rig: Rig, { command, args }: CommandLine) {
  const result = await rig.$.command.run({ command, args, origin: PERSON, presentation: PRESENTATION })
  await rig.clock.settle()

  return result
}

/** The answer to `/usage-meter <args>`. */
export async function ask(rig: Rig, args: string): Promise<string | undefined> {
  return (await runCommand(rig, { command: PLUGIN, args })).text
}

export async function turnAutoOn(rig: Rig, percent: number): Promise<void> {
  expect(await ask(rig, `auto ${percent}`), 'automatic compaction was turned on').toBe(
    `Automatic compaction is on at ${percent}%.`,
  )
}

export async function mountBand(rig: Rig, surface: Surface = 'terminal') {
  return rig.$.ui.mount({ plugin: PLUGIN, surface, component: 'AbovePrompt', props: BAND_PROPS })
}

export type Band = Awaited<ReturnType<typeof mountBand>>

export async function setSurvey(band: Band, hasSurvey: boolean): Promise<void> {
  await band.redraw({ ...BAND_PROPS, hasSurvey })
}

/** The words the band shows, buttons left out, in document order. */
export async function wordsOf(band: Band): Promise<string> {
  return collectWords(await band.drawn())
}

function collectWords(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(collectWords).join('')
  }
  if (typeof node !== 'object' || node === null) {
    return ''
  }

  const { type, children } = node as { type?: unknown; children?: unknown }

  return type === 'Button' ? '' : collectWords(children)
}

/** `text` without white space, for wording the band may space with separate elements. */
export function squash(text: string): string {
  return text.replace(/\s+/g, '')
}

export async function expectShows(band: Band, ...phrases: string[]): Promise<void> {
  const words = squash(await wordsOf(band))
  for (const phrase of phrases) {
    expect(words, `the band shows "${phrase}"`).toContain(squash(phrase))
  }
}

export async function expectHides(band: Band, ...phrases: string[]): Promise<void> {
  const words = squash(await wordsOf(band))
  for (const phrase of phrases) {
    expect(words, `the band does not show "${phrase}"`).not.toContain(squash(phrase))
  }
}

export async function labelOf(band: Band, key: ButtonKey): Promise<string | undefined> {
  return (await band.find({ type: 'Button', key }))?.text
}

/** Presses a button once it is known to be drawn, so a missing button fails as an assertion. */
export async function press(band: Band, key: ButtonKey): Promise<void> {
  expect(await labelOf(band, key), `a button with the key "${key}" is drawn`).toBeDefined()
  await band.press({ key })
}

/** The mod left the site to the engine: what is beneath is drawn and none of the mod's buttons are. */
export async function expectBandAbsent(band: Band): Promise<void> {
  expect(await band.keepsBeneath(), 'the engine drawing is kept').toBe(true)
  expect(await band.findAll({ type: 'Button' }), 'no button is drawn').toHaveLength(0)
  expect(await wordsOf(band), 'no text is drawn').toBe('')
}

export async function expectBandPresent(band: Band): Promise<void> {
  expect(await labelOf(band, 'compact'), 'the band is drawn').toBe('Compact')
}

export async function expand(band: Band): Promise<void> {
  expect(await labelOf(band, 'layout'), 'the band starts collapsed').toBe('Expand')
  await press(band, 'layout')
  expect(await labelOf(band, 'layout'), 'the band is expanded').toBe('Collapse')
}

/** Whether `work` finishes without the clock moving. */
export async function finishesAtOnce(rig: Rig, work: Promise<unknown>): Promise<boolean> {
  return finishesWithin(rig, 0, work)
}

/** Moves the clock on by `ms` and tells whether `work` has finished by then. */
export async function finishesWithin(rig: Rig, ms: number, work: Promise<unknown>): Promise<boolean> {
  let isFinished = false
  void work.then(
    () => {
      isFinished = true
    },
    () => undefined,
  )
  await letFinish(rig, () => isFinished)
  await rig.clock.advance(ms)
  await letFinish(rig, () => isFinished)

  return isFinished
}

/** Gives work that waits for no timer the rounds it needs: a command takes more than one to answer. */
async function letFinish(rig: Rig, isFinished: () => boolean): Promise<void> {
  for (let round = 0; round < SETTLE_ROUNDS && !isFinished(); round += 1) {
    await rig.clock.settle()
  }
}

/** The result of `work`, which must settle while the clock moves on by at most `ms`. The clock stops once it has. */
export async function during<T>(rig: Rig, ms: number, work: Promise<T>): Promise<T> {
  const settled = work.then(
    () => undefined,
    () => undefined,
  )
  const deadline = rig.clock.now() + ms
  let isSettled = await finishesAtOnce(rig, settled)
  while (!isSettled && rig.clock.now() < deadline) {
    isSettled = await finishesWithin(rig, Math.min(LOOK_STEP, deadline - rig.clock.now()), settled)
  }
  expect(isSettled, `it finished within ${ms} ms`).toBe(true)

  return work
}

/** Lets `work` go on by itself: over a store that hangs it may never finish, and is then dropped as the test ends. */
export function leaveRunning(work: Promise<unknown>): void {
  void work.catch(() => undefined)
}

/**
 * Settles this session's automatic compaction setting by choosing it. The harness's clock does not move past a redraw
 * that waits for the store, so a band that still has this setting to read stalls a test of a slow store until it times
 * out, before it reaches what it is about.
 */
export async function chooseAutoOff(rig: Rig): Promise<void> {
  expect(await ask(rig, 'auto off')).toBe('Automatic compaction is off.')
}

/** Time and engine events that could make the mod read its saved values again. */
export async function letTheModReread(rig: Rig): Promise<void> {
  await rig.clock.advance(5 * MINUTE)
  await measure(rig, { contextPercent: 5 })
  await runTurn(rig, 6)
}
