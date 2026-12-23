import { quietly } from './quiet'

/**
 * The store work for settings, one step at a time: a refresh cannot overlap a save, and saves land in the order they
 * were asked for. `waiting` counts the steps not yet finished. Held in this process; a step of a process that has
 * reloaded may overlap one of the new, which the held values (`isUnsaved`) make harmless.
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
