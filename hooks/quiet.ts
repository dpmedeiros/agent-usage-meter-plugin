/** Runs `work` and swallows its failure: nothing the mod does may block or change what passes through it (C3). */
export async function quietly(work: () => Promise<unknown>): Promise<void> {
  try {
    await work()
  } catch {
    // Deliberately nothing: there is no one to tell, and the mod's work is never worth failing a hook for.
  }
}

/** Starts `work` without waiting for it. It cannot fail the caller or leave an unhandled rejection. */
export function detached(work: () => Promise<unknown>): void {
  void quietly(work)
}
