import type { EngineInterface } from 'claude-code'

/** The ID of the session now running, which `/clear` and `/resume` change; undefined when the engine cannot say. */
export async function currentSessionId($: EngineInterface): Promise<string | undefined> {
  try {
    return await $.session.id()
  } catch {
    return undefined
  }
}
