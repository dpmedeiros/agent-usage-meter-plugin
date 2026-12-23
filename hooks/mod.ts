import type { PluginOptions, Timer } from 'claude-code'

import { createCycle } from './auto-attempts'
import type { Auto } from './auto-attempts'
import { thresholdFrom } from './compaction'
import { createReadingSaver } from './store'
import type { ReadingSaver, SharedKey } from './store'

/**
 * What one activation of the mod keeps in this process: lost on a hot reload, which runs `register` again.
 *
 * `writes` counts this process's changes to the shared settings, so that a read of the store that began before one
 * does not overwrite it. `unsaved` names each shared setting whose latest change has not been saved, with the number
 * of that change: such a value stays this session's own, and an older saved one never replaces it (R16).
 * `readingSaver` writes the saved reading one write at a time. `isSyncing` is true while the store work of an earlier
 * tick is still going.
 */
export type Mod = Auto & {
  writes: number
  unsaved: Map<SharedKey, number>
  readingSaver: ReadingSaver
  isSyncing: boolean
  ticker?: Timer
}

export function createMod(options: PluginOptions): Mod {
  return {
    cycle: createCycle(),
    memory: new Map(),
    defaultPercent: thresholdFrom(options.autoCompactPercent),
    unsaved: new Map(),
    writes: 0,
    readingSaver: createReadingSaver(),
    isSyncing: false,
  }
}
