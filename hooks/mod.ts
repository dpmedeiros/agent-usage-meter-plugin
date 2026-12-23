import type { PluginOptions, Timer } from 'claude-code'

import { createCycle } from './auto-attempts'
import type { Auto } from './auto-attempts'
import { thresholdFrom } from './compaction'
import { createQueue } from './queue'
import type { Queue } from './queue'
import { createReadingSaver } from './store'
import type { ReadingSaver } from './store'

/**
 * What one activation of the mod keeps in this process: lost on a hot reload, which runs `register` again. It holds
 * no setting: those are in `$.state`. `queue` runs the store work for settings one step at a time, and `readingSaver`
 * writes the saved reading one write at a time.
 */
export type Mod = Auto & {
  queue: Queue
  readingSaver: ReadingSaver
  ticker?: Timer
}

export function createMod(options: PluginOptions): Mod {
  return {
    cycle: createCycle(),
    defaultPercent: thresholdFrom(options.autoCompactPercent),
    queue: createQueue(),
    readingSaver: createReadingSaver(),
  }
}
