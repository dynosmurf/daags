import type { Entity, Readable } from '@daags/core'

/**
 * Adapt a DAAGS snapshot or view to a read-only Svelte store.
 * Do not expose a writable root's set method to Svelte's assignment syntax.
 */
export function toStore<T>(source: Readable<T>): Readable<T>
export function toStore<T, U>(
  source: Readable<T>,
  select: (snapshot: T) => U
): Readable<U>
export function toStore<T, U>(
  source: Readable<T>,
  select?: (snapshot: T) => U
): Readable<T | U> {
  return {
    subscribe(run) {
      return source.subscribe((value) => run(select ? select(value) : value))
    }
  }
}

export function entityStore<T>(entity: Entity<T, string>) {
  return toStore(entity, (snapshot) => snapshot.value)
}
