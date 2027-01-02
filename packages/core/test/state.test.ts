import { runInNewContext } from 'node:vm'
import { afterEach, expect, it, vi } from 'vitest'
import { Entity, History, Mutation } from '../src'

afterEach(() => {
  Entity.registered = {}
  Mutation.registered = []
  History.limit = 100
  History.clear()
})

function deferred<T>(PromiseType = Promise) {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new PromiseType<T>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

it('mounts only active edges and balances subscriptions through shared paths', () => {
  const root = new Entity('root', [], () => 1)
  const unused = vi.fn()
  new Entity('unused', [root], unused)
  let tip: Entity<number, string> = root
  for (let i = 0; i < 10; i++) {
    const a = new Entity('a' + i, [tip], () => 1)
    const b = new Entity('b' + i, [tip], () => 2)
    tip = new Entity(
      'sum' + i,
      [a, b],
      ([x, y]) => x.getState()! + y.getState()!
    )
  }
  tip.mount()
  tip.mount()
  expect(root.getTotalMounts()).toBe(2)
  expect(unused).not.toHaveBeenCalled()
  tip.unmount()
  expect(tip.getState()).toBe(3)
  tip.unmount()
  expect(root.getTotalMounts()).toBe(0)
})

it('publishes a consistent diamond once and skips unchanged input versions', () => {
  let value = 1
  const root = new Entity('x', [], () => value)
  const a = new Entity('a', [root], ([x]) => 2 * x.getState()!)
  const b = new Entity('b', [root], ([x]) => 3 * x.getState()!)
  const calculate = vi.fn(() => a.getState()! + b.getState()!)
  const sum = new Entity('sum', [a, b], calculate)
  sum.mount()
  const seen: (number | null)[] = []
  sum.onChange(() => seen.push(sum.getState()))
  value = 2
  root.handleParentChange()
  sum.handleParentChange()
  expect(calculate).toHaveBeenCalledTimes(2)
  expect(seen).toEqual([10])
})

it('batches multiple roots in a mutation and drains listener writes', () => {
  let x = 1
  let y = 2
  const a = new Entity('a', [], () => x)
  const b = new Entity('b', [], () => y)
  const total = new Entity('sum', [a, b], () => a.getState()! + b.getState()!)
  const update = new Mutation('update', [a, b], (deps) => {
    x++
    deps.a.handleParentChange()
    y++
    deps.b.handleParentChange()
  })
  total.mount()
  const seen: (number | null)[] = []
  const once = () => {
    total.cancelOnChange(once)
    x++
    a.handleParentChange()
  }
  total.onChange(once)
  total.onChange(() => seen.push(total.getState()))
  update.getFn()()
  expect(seen).toEqual([5, 6])
})

it('ignores superseded promises, synchronous replacements and unmounted completions', async () => {
  const first = deferred<string>()
  const second = deferred<string>()
  let value: string | Promise<string> = first.promise
  const node = new Entity('node', [], () => value)
  node.mount()
  value = second.promise
  node.refresh()
  first.reject(new Error('obsolete'))
  await Promise.resolve()
  expect(node.pendingPromise).toBe(second.promise)
  value = 'cache'
  node.refresh()
  second.resolve('old')
  await Promise.resolve()
  expect(node.getState()).toBe('cache')
  const third = deferred<string>()
  value = third.promise
  node.refresh()
  node.unmount()
  third.resolve('late')
  await Promise.resolve()
  expect(node.getState()).toBeNull()
})

it('releases blocked work even when the last async value is unchanged', async () => {
  let value = 1
  const remote = new Entity('remote', [], async () => 10)
  const local = new Entity('local', [], () => value)
  const total = new Entity(
    'total',
    [remote, local],
    ([r, l]) => r.getState()! + l.getState()!
  )
  total.mount()
  await Promise.resolve()
  expect(total.getState()).toBe(11)
  remote.refresh()
  value++
  local.refresh()
  expect(total.pendingParentCount).toBe(1)
  await Promise.resolve()
  expect(total.pendingParentCount).toBe(0)
  expect(total.getState()).toBe(12)
})

it('waits for all inputs when attaching late, including a first null', async () => {
  const a = deferred<null>()
  const b = deferred<null>()
  const left = new Entity('left', [], () => a.promise)
  const right = new Entity('right', [], () => b.promise)
  left.mount()
  const derive = vi.fn(() => left.getState() ?? 'empty')
  const child = new Entity('child', [left, right], derive)
  child.mount()
  expect(child.pendingParentCount).toBe(2)
  a.resolve(null)
  await Promise.resolve()
  expect(derive).not.toHaveBeenCalled()
  b.resolve(null)
  await Promise.resolve()
  expect(child.pendingParentCount).toBe(0)
  expect(child.getState()).toBe('empty')
})

it('propagates errors, releases pending state and recovers on retry', async () => {
  const failure = new Error('offline')
  const run = vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce(42)
  const parent = new Entity('parent', [], run)
  const child = new Entity('child', [parent], () => parent.getState())
  child.mount()
  await expect(parent.pendingPromise).rejects.toBe(failure)
  expect(parent.pendingPromise).toBeNull()
  expect(child.pendingParentCount).toBe(0)
  expect(child.getSnapshot()).toMatchObject({ status: 'error', error: failure })
  parent.refresh()
  await parent.pendingPromise
  expect(child.getSnapshot()).toEqual({
    value: 42,
    status: 'idle',
    error: null
  })
})

it('preserves reference equality for equal values and updates date-only edits', () => {
  let time = 1000
  const event = new Entity('event', [], () => ({ start: new Date(time) }))
  const ms = new Entity('ms', [event], () => event.getState()!.start.getTime())
  ms.mount()
  const before = event.getState()
  event.refresh()
  expect(event.getState()).toBe(before)
  time = 2000
  event.refresh()
  expect(ms.getState()).toBe(time)
})

it('can decide equality without traversing an immutable result', () => {
  const read = vi.fn(() => 1)
  const value = () =>
    Object.freeze({
      get nested() {
        return read()
      }
    })
  let result = value()
  const item = new Entity('item', [], () => result, {
    immutable: true,
    equals: Object.is
  })
  const run = vi.fn()
  const stop = item.subscribe(run)
  item.refresh()
  expect(run).toHaveBeenCalledTimes(1)
  result = value()
  item.refresh()
  expect(run).toHaveBeenCalledTimes(2)
  expect(item.getState()).toBe(result)
  expect(read).not.toHaveBeenCalled()
  stop()
})

it('can reuse a version or defer to deep equality without losing copy protection', () => {
  let data = { version: 1, items: [1] }
  const item = new Entity('item', [], () => data, {
    equals: (a, b) =>
      a.version && b.version ? a.version === b.version : undefined
  })
  const compute = vi.fn(() => item.getState()!.items[0])
  const child = new Entity('child', [item], compute)
  child.mount()
  const first = item.getState()
  const revision = History.getRevision()
  data = { version: 1, items: [2] }
  item.refresh()
  expect(item.getState()).toBe(first)
  expect(compute).toHaveBeenCalledTimes(1)
  expect(History.getRevision()).toBe(revision)
  data = { version: 2, items: [3] }
  item.refresh()
  data.items[0] = 4
  expect(item.getState()!.items).toEqual([3])
  expect(child.getState()).toBe(3)
  data = { version: 0, items: [4] }
  item.refresh()
  const unversioned = item.getState()
  item.refresh()
  expect(item.getState()).toBe(unversioned)
  data.items[0] = 5
  item.refresh()
  expect(child.getState()).toBe(5)
  child.unmount()
})

it('never hides clearing or restoring a value behind a comparator', () => {
  let value: number | null = 1
  const equals = vi.fn(() => true)
  const item = new Entity('item', [], () => value, { equals })
  item.mount()
  expect(item.getState()).toBe(1)
  value = null
  item.refresh()
  expect(item.getState()).toBeNull()
  value = 2
  item.refresh()
  expect(item.getState()).toBe(2)
  expect(equals).not.toHaveBeenCalled()
  item.unmount()
})

it('discards a comparison that releases the branch, including an async failure', async () => {
  let value: number | Promise<number> = 1
  const item: Entity<number, string> = new Entity('item', [], () => value, {
    equals() {
      item.unmount()
      if (value instanceof Promise) {
        throw Error('released')
      }
      return false
    }
  })
  item.mount()
  value = 2
  item.refresh()
  expect(item.getState()).toBeNull()
  item.mount()
  value = Promise.resolve(3)
  item.refresh()
  await item.pendingPromise
  expect(item.getSnapshot()).toEqual({
    value: null,
    status: 'idle',
    error: null
  })
})

it('rejects duplicate keys and cycles and maintains both directions of an edge', () => {
  const a = new Entity('a', [], () => 1)
  const b = new Entity('b', [], () => 2)
  a.addChild(b)
  b.getParents().pop()
  expect(b.getParents()).toEqual([a])
  expect(() => a.addParent(b)).toThrow(/cyclic/i)
  expect(() => new Entity('a', [], () => 3)).toThrow(/duplicate/i)
})

it('bounds history, snapshots only with a subscriber and captures arguments by value', () => {
  History.limit = 2
  const item = { name: 'before' }
  const mutate = new Mutation('rename', [], (_, arg: typeof item) => {
    arg.name = 'after'
  })
  mutate.getFn()(item)
  const entry = History.events[0]
  expect(entry.type === 'mutation' && entry.args[0]).toEqual({ name: 'before' })
  expect(entry.snapshot).toEqual({})
  const stop = History.subscribe(() => {})
  try {
    let value = 0
    const node = new Entity('node', [], () => ++value)
    node.mount()
    node.refresh()
    expect(History.events.map((event) => event.snapshot.node.value)).toEqual([
      1, 2
    ])
    History.limit = 0
    node.refresh()
    expect(History.events).toHaveLength(0)
  } finally {
    stop()
  }
})

it('acquires each parent once when a mount observer mounts the child again', () => {
  const init = vi.fn(() => 1)
  const root = new Entity('root', [], init)
  const child = new Entity('child', [root], () => root.getState()! * 2)
  const again = () => {
    root.cancelOnMount(again)
    child.mount()
  }
  root.onMountChange(again)
  child.mount()
  expect(init).toHaveBeenCalledTimes(1)
  expect(child.getState()).toBe(2)
  expect(root.getTotalMounts()).toBe(1)
  child.unmount()
  child.unmount()
  expect(root.getTotalMounts()).toBe(0)
})

it('releases all inputs when a mount observer immediately unmounts a join', () => {
  const a = new Entity('a', [], () => 1)
  const b = new Entity('b', [], () => 2)
  const join = new Entity('join', [a, b], () => 3)
  a.onMountChange(() => join.unmount())
  join.mount()
  expect([a, b, join].map((n) => n.getTotalMounts())).toEqual([0, 0, 0])
})

it('drains sibling listeners, child notifications and queued writes after a listener throws', () => {
  let value = 1
  const root = new Entity('root', [], () => value)
  const child = new Entity('child', [root], () => root.getState()! * 2)
  child.mount()
  const seen: number[] = []
  const broken = () => {
    root.cancelOnChange(broken)
    value++
    root.refresh()
    throw new Error('broken observer')
  }
  root.onChange(broken)
  const sibling = vi.fn()
  root.onChange(sibling)
  child.onChange(() => seen.push(child.getState()!))
  value = 2
  expect(() => root.refresh()).toThrow('broken observer')
  expect(sibling).toHaveBeenCalledTimes(2)
  expect(seen).toEqual([4, 6])
})

it('retains a failed computation until its inputs change or it is explicitly retried', async () => {
  let url = '/one?a'
  const path = new Entity('url', [], () => url)
  const key = new Entity('key', [path], () => path.getState()!.split('?')[0])
  const run = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(1)
  const data = new Entity('load', [key], run)
  data.mount()
  await expect(data.pendingPromise).rejects.toThrow('offline')
  url = '/one?b'
  path.refresh()
  path.refresh()
  expect(run).toHaveBeenCalledTimes(1)
  expect(data.getSnapshot().status).toBe('error')
  data.refresh()
  await data.pendingPromise
  expect(data.getState()).toBe(1)
  url = '/two'
  path.refresh()
  await data.pendingPromise
  expect(run).toHaveBeenCalledTimes(3)
})

it('restores a local failure when an inherited error clears with the same inputs', () => {
  let offline = false
  let value = 1
  const source = new Entity('source', [], () => {
    if (offline) {
      throw new Error('parent failed')
    }
    return value
  })
  const run = vi.fn(() => {
    if (value === 1) {
      throw new Error('child failed')
    }
    return value
  })
  const child = new Entity('child', [source], run)
  child.mount()
  offline = true
  source.refresh()
  expect(child.getSnapshot().error).toEqual(new Error('parent failed'))
  offline = false
  source.refresh()
  expect(child.getSnapshot().error).toEqual(new Error('child failed'))
  expect(run).toHaveBeenCalledTimes(1)
  value++
  source.refresh()
  expect(child.getState()).toBe(2)
})

it('settles a failed async clone without leaving a pending child', async () => {
  let invalid = true
  const data = new Entity('data', [], async () => ({
    get value() {
      if (invalid) {
        throw new Error('unreadable')
      }
      return 1
    }
  }))
  const field = new Entity('field', [data], () => data.getState()?.value)
  field.mount()
  await Promise.resolve()
  expect(data.pendingPromise).toBeNull()
  expect(field.getSnapshot().status).toBe('error')
  expect(field.pendingParentCount).toBe(0)
  invalid = false
  data.refresh()
  await Promise.resolve()
  expect(field.getState()).toBe(1)
})

it('records data fields without reading accessors or blocking the action', () => {
  const getter = vi.fn(() => {
    throw new Error('not available')
  })
  const item = {
    id: 17,
    nested: Object.defineProperty({ name: 'before' }, 'detail', {
      enumerable: true,
      get: getter
    })
  }
  const save = new Mutation('save', [], (_, arg: typeof item) => {
    arg.nested.name = 'changed'
    return arg.id
  })
  const run = save.getFn()
  expect(run(item)).toBe(17)
  expect(getter).not.toHaveBeenCalled()
  const entry = History.events.at(-1)!
  expect(entry.type === 'mutation' && entry.args).toEqual([
    { id: 17, nested: { name: 'before' } }
  ])
  const stop = History.subscribe(() => {})
  try {
    expect(run(item)).toBe(17)
    expect(getter).not.toHaveBeenCalled()
    const opaque = new Proxy(item, {
      ownKeys() {
        throw new Error('opaque')
      }
    })
    expect(run(opaque)).toBe(17)
    const shared = { ...item, same: item.nested, self: {} }
    shared.self = shared
    expect(run(shared)).toBe(17)
    const latest = History.events.at(-1)!
    if (latest.type !== 'mutation') {
      throw new Error('Missing mutation')
    }
    const copy = latest.args[0] as typeof shared
    expect(copy.same).toBe(copy.nested)
    expect(copy.self).toBe('[Circular]')
  } finally {
    stop()
  }
})

it('records partial settlement and topology changes without rewriting older frames', async () => {
  const first = deferred<number>()
  const second = deferred<number>()
  const a = new Entity('a', [], () => first.promise)
  const b = new Entity('b', [], () => second.promise)
  const pair = new Entity('pair', [a, b], () => true)
  const mark = new Mutation('mark', [], () => {}).getFn()
  const stop = History.subscribe(() => {})
  try {
    pair.mount()
    mark()
    const before = History.events.at(-1)!.snapshot
    first.resolve(1)
    await first.promise
    mark()
    const after = History.events.at(-1)!.snapshot
    expect(before.pair.pendingParentCount).toBe(2)
    expect(after.pair.pendingParentCount).toBe(1)
    expect(after.b).toBe(before.b)
    expect(after).toEqual(History.capture())
    second.resolve(2)
    await second.promise
    pair.unmount()
    expect(History.events.at(-3)!.snapshot.pair.mounts).toBe(0)
    const late = new Entity('late', [], () => 3)
    pair.addParent(late)
    mark()
    expect(History.events.at(-1)!.snapshot).toEqual(History.capture())
    expect(before.pair.parents).toEqual(['a', 'b'])
  } finally {
    stop()
  }
})

it('runs setup for a nested mount before reading its initial value', () => {
  let value = 1
  const first = new Entity('first', [], () => 0)
  const second = new Entity('second', [], () => value)
  const seen: (number | null)[] = []
  first.onMountChange(() => second.mount())
  second.onMountChange(() => {
    value = 42
  })
  second.onChange(() => seen.push(second.getState()))
  first.mount()
  expect(seen).toEqual([42])
})

const OtherPromise = runInNewContext('Promise') as PromiseConstructor

it.each([Promise, OtherPromise])(
  'preserves mutation failures when an observer throws (realm %#)',
  async (PromiseType) => {
    let value = 0
    const node = new Entity('node', [], () => value)
    node.mount()
    const observerError = new Error('observer')
    node.onChange(() => {
      throw observerError
    })
    const report = vi.fn()
    vi.stubGlobal('reportError', report)
    const failure = new Error('write failed')
    const write = deferred<number>(PromiseType)
    const save = new Mutation('save', [node], () => {
      value++
      node.refresh()
      return write.promise
    })
    try {
      const result = save.getFn()()
      expect(result).toBe(write.promise)
      write.reject(failure)
      await expect(result).rejects.toBe(failure)
      expect(report).toHaveBeenCalledWith(observerError)
      expect(() =>
        Entity.batch(() => {
          value++
          node.refresh()
          throw failure
        })
      ).toThrow(failure)
      expect(report).toHaveBeenCalledTimes(2)
    } finally {
      vi.unstubAllGlobals()
    }
  }
)

it('skips a released child even if history removed it mid-traversal', async () => {
  let value = 1
  const source = new Entity('source', [], () => value)
  const run = vi.fn(async () => source.getState())
  const child = new Entity('child', [source], run)
  child.mount()
  await child.pendingPromise
  const stop = History.subscribe(() => {
    stop()
    child.unmount()
  })
  value++
  source.refresh()
  expect(run).toHaveBeenCalledTimes(1)
  expect(child.getSnapshot()).toEqual({
    value: null,
    status: 'idle',
    error: null
  })
  expect(child.pendingPromise).toBeNull()
})

it.each(['source', 'child'])(
  'drops stale notifications when a %s listener reactivates the child',
  (key) => {
    let value = 1
    const source = new Entity('source', [], () => value)
    const child = new Entity('child', [source], () => 2 * source.getState()!)
    child.mount()
    const trigger = key === 'source' ? source : child
    const reset = () => {
      trigger.cancelOnChange(reset)
      child.unmount()
      child.mount()
    }
    const seen: (number | null)[] = []
    trigger.onChange(reset)
    child.onChange(() => seen.push(child.getState()))
    value++
    source.refresh()
    expect(seen).toEqual([4])
  }
)

it('records a repeated date by value without labeling it as a cycle', () => {
  const time = new Date(2026, 8, 1)
  const save = new Mutation(
    'range',
    [],
    (_, range: { from: Date; to: Date }) => range
  )
  save.getFn()({ from: time, to: time })
  const entry = History.events.at(-1)!
  expect(entry.type === 'mutation' && entry.args).toEqual([
    { from: time, to: time }
  ])
})

it('settles a query from another realm and ignores work that releases itself', async () => {
  const request = deferred<number>(OtherPromise)
  let release = false
  const node = new Entity('node', [], () => {
    if (release) {
      node.unmount()
    }
    return request.promise
  })
  node.mount()
  expect(node.getSnapshot().status).toBe('pending')
  request.resolve(5)
  await node.pendingPromise
  expect(node.getState()).toBe(5)
  const notify = vi.fn()
  node.onChange(notify)
  release = true
  node.refresh()
  await Promise.resolve()
  expect(node.getSnapshot()).toEqual({
    value: null,
    status: 'idle',
    error: null
  })
  expect(node.pendingPromise).toBeNull()
  expect(notify).not.toHaveBeenCalled()
})

it('separates mutations in one tick and distinguishes refreshes from propagation', () => {
  let count = 0
  let offset = 0
  const input = new Entity('input', [], () => count)
  const sum = new Entity('sum', [input], () => input.getState()! + offset)
  const change = new Mutation('add', [input], () => {
    count++
    input.refresh()
  }).getFn()
  sum.mount()
  expect(new Set(History.events.map((e) => e.cause.id)).size).toBe(1)
  expect(History.events[0].cause).toMatchObject({ type: 'mount', key: 'sum' })
  History.clear()
  change()
  change()
  offset++
  sum.refresh()
  const events = History.events
  expect(events.map((e) => e.derived)).toEqual([
    false,
    false,
    true,
    false,
    false,
    true,
    false
  ])
  expect(events[0].tick).toBe(events[3].tick)
  expect(events[0].cause).toMatchObject({ type: 'mutation', key: 'add' })
  expect(events[2].cause).toBe(events[0].cause)
  expect(events[3].cause.id).not.toBe(events[0].cause.id)
  expect(events[5].cause).toBe(events[3].cause)
  expect(events[6].cause).toMatchObject({ type: 'refresh', key: 'sum' })
  sum.unmount()
})

it('retains the initiating cause when async calculations settle out of order', async () => {
  const one = deferred<number>()
  const two = deferred<number>()
  const start = (name: string, request: Promise<number>) => {
    let ready = false
    const input = new Entity(name, [], () => (ready ? request : 0))
    const double = new Entity(
      name + 'Double',
      [input],
      () => 2 * input.getState()!
    )
    double.mount()
    new Mutation('read', [input], () => {
      ready = true
      input.refresh()
    }).getFn()()
    return History.events.at(-1)!.cause
  }
  const first = start('first', one.promise)
  const second = start('second', two.promise)
  expect(first.id).not.toBe(second.id)
  History.clear()
  two.resolve(5)
  await two.promise
  one.reject(new Error('unavailable'))
  await one.promise.catch(() => {})
  expect(History.events.map((e) => [e.type, e.derived, e.cause])).toEqual([
    ['change', false, second],
    ['change', true, second],
    ['error', false, first],
    ['error', true, first]
  ])
})

it('keeps nested and deferred writes in their own groups without leaking context', () => {
  let a = 0
  let b = 0
  const foo = new Entity('foo', [], () => ++a)
  const bar = new Entity('bar', [], () => ++b)
  foo.mount()
  bar.mount()
  const inner = new Mutation('inner', [bar], () => bar.refresh()).getFn()
  const outer = new Mutation('outer', [foo], () => {
    inner()
    foo.refresh()
    return History.bindCause(() => foo.refresh())
  }).getFn()
  History.clear()
  const later = outer()
  const [first, second] = History.events
  const update = (key: string) =>
    History.events.find((e) => e.type === 'change' && e.entity.key === key)
  expect(update('foo')?.cause).toBe(first.cause)
  expect(update('bar')?.cause).toBe(second.cause)
  later()
  expect(History.events.at(-1)?.cause).toBe(first.cause)
  foo.refresh()
  expect(History.events.at(-1)?.cause.type).toBe('refresh')
  expect(() =>
    new Mutation('fail', [], () => {
      throw Error('oops')
    }).getFn()()
  ).toThrow('oops')
  bar.refresh()
  expect(History.events.at(-1)?.cause.type).toBe('refresh')
})

it('distinguishes waiting for a parent from starting a child request', async () => {
  const slow = deferred<number>()
  const later = deferred<number>()
  const parent = new Entity('parent', [], () => slow.promise)
  const child = new Entity('child', [parent], () => later.promise)
  const updates = vi.fn()
  child.onChange(updates)
  child.mount()
  const waiting = History.events.at(-1)!
  expect(waiting).toMatchObject({ type: 'get', entity: { key: 'child' } })
  expect(waiting.request).toBeUndefined()
  expect(History.events.filter((event) => event.request)).toHaveLength(1)
  slow.resolve(1)
  await slow.promise
  // The child is already pending. The recorder should see the new attempt
  // without generating another notification for consumers.
  expect(updates).toHaveBeenCalledTimes(1)
  later.resolve(2)
  await later.promise
  expect(updates).toHaveBeenCalledTimes(2)
  const attempts = History.events.filter((event) => event.request)
  expect(attempts.map((event) => event.origin)).toEqual([
    'request',
    'response',
    'request',
    'response'
  ])
  expect(attempts[0].request).toBe(attempts[1].request)
  expect(attempts[2].request).toBe(attempts[3].request)
  expect(attempts[0].request?.id).not.toBe(attempts[2].request?.id)
  expect(attempts.every((event) => event.cause === waiting.cause)).toBe(true)
})

it('gives a restarted entity a new ID and ignores stale or unmounted outcomes', async () => {
  const old = deferred<number>()
  const fresh = deferred<number>()
  const last = deferred<number>()
  const inputs = [old, fresh, last]
  const node = new Entity('query', [], () => inputs.shift()!.promise)
  node.mount()
  const first = History.events.at(-1)!
  node.refresh()
  const second = History.events.at(-1)!
  expect(second.origin).toBe('request')
  expect(second.request?.id).not.toBe(first.request?.id)
  old.resolve(1)
  await old.promise
  expect(History.events.at(-1)).toBe(second)
  History.limit = 1
  fresh.reject(new Error('Offline'))
  await fresh.promise.catch(() => {})
  expect(History.events[0]).toMatchObject({
    origin: 'error',
    request: second.request,
    durationMs: expect.any(Number)
  })
  node.refresh()
  node.unmount()
  last.resolve(3)
  await last.promise
  expect(History.events[0].type).toBe('unmount')
})

it('pairs overlapping writes by attempt, measures both and keeps pushes independent', async () => {
  const a = deferred<number>()
  const b = deferred<number>()
  let value = 0
  const input = new Entity('input', [], () => value)
  const double = new Entity('double', [input], () => input.getState()! * 2)
  double.mount()
  History.clear()
  const save = new Mutation('save', [input], () => [
    History.request('write', [input], () => a.promise),
    History.request('write', [input], () => b.promise)
  ]).getFn()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(100)
  try {
    const [first, second] = save()
    const [action, startA, startB] = History.events
    expect(startA.request?.id).not.toBe(startB.request?.id)
    expect(startA.durationMs).toBeUndefined()
    clock.mockReturnValue(120)
    const result = History.push('message', [input], () => {
      value++
      input.refresh()
      return 'accepted'
    })
    expect(result).toBe('accepted')
    clock.mockReturnValue(135)
    b.resolve(42)
    expect(await second).toBe(42)
    clock.mockReturnValue(188)
    const failure = Error('failed')
    a.reject(failure)
    await expect(first).rejects.toBe(failure)
    expect(History.events.map((event) => event.origin)).toEqual([
      'mutation',
      'request',
      'request',
      'push',
      'direct',
      'derived',
      'response',
      'error'
    ])
    const [, , , push, direct, derived, response, error] = History.events
    expect(push).toMatchObject({
      operation: { key: 'message', targets: ['input'] },
      cause: { type: 'push', key: 'message' }
    })
    expect(direct.cause).toBe(push.cause)
    expect(derived.cause).toBe(push.cause)
    expect(push.cause).not.toBe(action.cause)
    expect(response).toMatchObject({ request: startB.request, durationMs: 35 })
    expect(error).toMatchObject({ request: startA.request, durationMs: 88 })
    expect(error).toMatchObject({ message: 'failed' })
    for (const event of [startA, startB, response, error]) {
      expect(event.cause).toBe(action.cause)
    }
  } finally {
    clock.mockRestore()
  }
})

it('keeps explicit operations transparent when history is off or callbacks throw', async () => {
  const node = new Entity('value', [], () => 3)
  const error = Error('offline')
  await expect(
    History.request('read', [], () => {
      throw error
    })
  ).rejects.toBe(error)
  expect(History.events.map((event) => event.origin)).toEqual([
    'request',
    'error'
  ])
  expect(() =>
    History.push('change', [], () => {
      throw error
    })
  ).toThrow(error)
  node.mount()
  expect(History.events.at(-1)?.cause.type).toBe('mount')
  History.limit = 0
  expect(History.push('value', [node], () => 4)).toBe(4)
  expect(await History.request('read', [node], async () => 7)).toBe(7)
  expect(History.events).toHaveLength(0)
})

it('records only operation metadata and never reads a rejection accessor', async () => {
  const node = new Entity('messages', [], () => 1)
  const targets = [node]
  const read = vi.fn(() => {
    throw new Error('private')
  })
  const reason = Object.defineProperty({}, 'message', { get: read })
  const response = { body: 'private' }
  const task = History.request('send', targets, async () => response)
  targets.length = 0
  expect(await task).toBe(response)
  await expect(
    History.request('send', [node], async () => {
      throw reason
    })
  ).rejects.toBe(reason)
  expect(read).not.toHaveBeenCalled()
  expect(History.events[1]).toMatchObject({
    operation: { key: 'send', targets: ['messages'] }
  })
  expect(JSON.stringify(History.events)).not.toContain('private')
})
