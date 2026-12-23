import type { PluginOptions, Timer } from 'claude-code'

import { createCycle } from './auto-compact'
import type { Auto } from './auto-compact'
import { thresholdFrom } from './compaction'

/**
 * What one activation of the mod keeps in this process: lost on a hot reload, which runs `register` again.
 * `writes` counts this process's changes to the shared settings, so that a read of the store that began before one
 * does not overwrite it.
 */
export type Mod = Auto & { writes: number; ticker?: Timer }

export function createMod(options: PluginOptions): Mod {
  return {
    cycle: createCycle(),
    memory: new Map(),
    defaultPercent: thresholdFrom(options.autoCompactPercent),
    writes: 0,
  }
}
