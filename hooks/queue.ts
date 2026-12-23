import { quietly } from './quiet'

/**
 * The store work for settings, one step at a time: a refresh cannot overlap a save, and saves land in the order they
 * were asked for. `waiting` counts the steps not yet finished. Held in this process; a step begun before a hot
 * reload may overlap one of the new. The held `isUnsaved` marker protects a choice not yet saved, but not one already
 * saved: an old refresh that read the store before the save landed may replace it with the older saved value, until
 * the next refresh a minute later.
 */
export type Queue = { last: Promise<void>; waiting: number }

export function createQueue(): Queue {
  return { last: Promise.resolve(), waiting: 0 }
}

/**
 * Runs `step` once every earlier step has finished, and resolves when it has. A step that fails or never finishes
 * holds up the steps after it and nothing else; it never makes this reject.
 */
export function enqueue(queue: Queue, step: () => Promise<unknown>): Promise<void> {
  queue.waiting += 1

  const finished = queue.last.then(() => quietly(step)).then(() => {
    queue.waiting -= 1
  })

  queue.last = finished

  return finished
}
