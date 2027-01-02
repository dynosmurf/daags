import { recordedNode } from './recording'
import {
  Entity,
  type EntitySnapshot,
  type HistoryEvent,
  type Mutation,
  type Readable
} from './state'

const absent: EntitySnapshot<never> = Object.freeze({
  value: null,
  status: 'idle',
  error: null
})

/** Historical reads never fall through to a node's current value. */
export function readSnapshot<T>(
  entity: Entity<T, string>,
  frame: HistoryEvent | null
): EntitySnapshot<T> {
  if (!frame) {
    return entity.getSnapshot()
  }
  return (
    (recordedNode(frame, entity.key) as EntitySnapshot<T> | undefined) ?? absent
  )
}

type Node = Entity<unknown, string>
type Bindings = Record<string, Node>

export type ViewSnapshot<B extends Bindings> = {
  readonly frame: HistoryEvent | null
  readonly nodes: {
    readonly [K in keyof B]: ReturnType<B[K]['getSnapshot']>
  }
}

export interface View<B extends Bindings> extends Readable<ViewSnapshot<B>> {
  readonly frame: HistoryEvent | null
  select(frame: HistoryEvent | null): void
  run<D extends readonly Node[], P extends unknown[], R>(
    mutation: Mutation<D, P, R, string>,
    ...args: P
  ): R
}

/** Share one set of live reads and an optional replay cursor across renderers. */
export function createView<B extends Bindings>(
  bindings: B,
  name = 'view'
): View<B> {
  type Listener = (value: ViewSnapshot<B>) => void
  const entries = Object.entries(bindings)
  const entities = new Set(Object.values(bindings))
  const listeners = new Set<Listener>()
  const releases: (() => void)[] = []
  let frame: HistoryEvent | null = null
  let latest: ViewSnapshot<B> | undefined
  let connecting = false

  function publish() {
    if (connecting || !listeners.size) {
      return
    }
    // A batch can notify several nodes with the same final snapshots.
    const previous = latest
    if (
      previous &&
      previous.frame === frame &&
      entries.every(
        ([key, node]) => previous.nodes[key] === readSnapshot(node, frame)
      )
    ) {
      return
    }
    const nodes = Object.fromEntries(
      entries.map(([key, node]) => [key, readSnapshot(node, frame)])
    ) as ViewSnapshot<B>['nodes']
    const current = { frame, nodes }
    latest = current
    const errors: unknown[] = []
    for (const listener of [...listeners]) {
      if (latest !== current) {
        break // A listener already selected another frame.
      }
      if (listeners.has(listener)) {
        try {
          listener(current)
        } catch (error) {
          errors.push(error)
        }
      }
    }
    if (errors.length) {
      throw errors.length === 1
        ? errors[0]
        : new AggregateError(errors, 'View observers failed')
    }
  }

  function connect() {
    // A preview opened on a frame starts no requests. A live view keeps its
    // connection while inspecting the past so returning to live is immediate.
    if (frame || connecting || releases.length || !listeners.size) {
      return
    }
    connecting = true
    try {
      Entity.batch(() => {
        for (const node of entities) {
          releases.push(node.subscribe(publish, name))
        }
      })
    } finally {
      connecting = false
    }
  }

  function subscribe(run: Listener) {
    const notify: Listener = (value) => run(value)
    listeners.add(notify)
    function release() {
      if (listeners.delete(notify) && !listeners.size) {
        latest = undefined
        Entity.batch(() => releases.splice(0).forEach((off) => off()))
      }
    }
    try {
      if (latest) {
        notify(latest)
      } else {
        connect()
        publish()
      }
      return release
    } catch (error) {
      release()
      throw error
    }
  }

  return {
    subscribe,
    get frame() {
      return frame
    },
    select(next) {
      frame = next?.hasSnapshot ? next : null
      connect()
      publish()
    },
    run(mutation, ...args) {
      if (frame) {
        throw new Error('Cannot run ' + mutation.key + ' in a read-only replay')
      }
      return mutation.getFn()(...args)
    }
  }
}
