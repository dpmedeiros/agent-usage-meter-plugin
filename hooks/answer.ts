import type { EngineInterface } from 'claude-code'

import { parseRequest } from './command'
import type { Request } from './command'
import { setBandOn, turnAutoOff, turnAutoOn } from './controls'
import type { Mod } from './mod'
import { settingOf } from './settings'
import { readShared } from './state'
import type { AutoSetting } from './state'
import { currentSessionId } from './store'

export const USAGE = 'Usage: /usage-meter [on|off|status|auto on|auto off|auto <15-99>]'
const FAILED = 'usage-meter could not do that.'

/** The answer to `/usage-meter <args>`: one line of text (M1-M4). */
export async function answerCommand($: EngineInterface, mod: Mod, args: string): Promise<{ text: string }> {
  try {
    return { text: await answerRequest($, mod, parseRequest(args)) }
  } catch {
    return { text: FAILED }
  }
}

async function answerRequest($: EngineInterface, mod: Mod, request: Request): Promise<string> {
  switch (request.kind) {
    case 'band':
      await setBandOn($, mod, request.isOn)

      return `usage-meter is now ${request.isOn ? 'on' : 'off'}.`
    case 'status':
      return statusLine($, mod)
    case 'auto':
      return autoLine(request.isOn ? await turnAutoOn($, mod) : await turnAutoOff($, mod), mod)
    case 'threshold':
      return autoLine(await turnAutoOn($, mod, request.percent), mod)
    case 'usage':
      return USAGE
  }
}

async function statusLine($: EngineInterface, mod: Mod): Promise<string> {
  const { isOn } = await readShared($)
  const sessionId = await currentSessionId($)
  const auto = sessionId === undefined ? null : await settingOf($, sessionId)

  return `usage-meter is ${isOn.value ? 'on' : 'off'}. ${autoLine(auto ?? { isOn: false }, mod)}`
}

function autoLine(setting: AutoSetting, mod: Mod): string {
  return setting.isOn
    ? `Automatic compaction is on at ${setting.percent ?? mod.defaultPercent}%.`
    : 'Automatic compaction is off.'
}
