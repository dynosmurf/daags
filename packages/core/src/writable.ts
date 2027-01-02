import { Entity } from './state'

function copyInput<T>(value: T): T {
  // Scalars are immutable. Let structuredClone validate everything else.
  if (
    value === null ||
    value === undefined ||
    typeof value === 'number' ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return value
  }
  return structuredClone(value)
}

/**
 * A writable root. Its input outlives the graph's mounted snapshot, so
 * updates also compose before the first mount and inside a mutation batch.
 * Keep async work in dependent entities.
 */
export class State<T, K extends string = string> extends Entity<T, K, []> {
  private current: T

  constructor(key: K, initial: T) {
    // A failed copy must not leave a key registered in the graph.
    const value = copyInput(initial)
    super(key, [], () => this.current)
    this.current = value
  }

  /** Read the latest input without mounting the graph or waiting for a batch. */
  get(): T {
    return copyInput(this.current)
  }

  set(next: T) {
    if (!Object.is(next, this.current)) {
      this.current = copyInput(next)
      this.refresh()
    }
  }

  update(change: (current: T) => T) {
    // A failed updater or a retained reference cannot mutate the stored input.
    this.set(change(this.get()))
  }

  override addParent(): never {
    throw new TypeError('A writable state must be a root entity')
  }
}
