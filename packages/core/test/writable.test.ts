import { afterEach, expect, it, vi } from 'vitest'
import { Entity, History, Mutation, State } from '../src'

afterEach(() => {
  Entity.registered = Object.create(null)
  Mutation.registered = []
  History.clear()
  History.limit = 100
})

it('retains writes across inactive periods without waking dependent work', async () => {
  History.limit = 0
  const count = new State('count', 1)
  const compute = vi.fn(async () => count.getState()! * 10)
  const price = new Entity('price', [count], compute)
  expect(count.get()).toBe(1)
  count.update((n) => n + 1)
  expect(compute).not.toHaveBeenCalled()
  const seen: unknown[] = []
  const stop = price.subscribe((s) => seen.push([s.value, s.status]))
  await price.pendingPromise
  stop()
  expect(count.isMounted()).toBe(false)
  expect(count.getState()).toBeNull()
  count.set(3)
  count.update((n) => n + 1)
  expect(count.get()).toBe(4)
  expect(compute).toHaveBeenCalledTimes(1)
  const off = price.subscribe((s) => seen.push([s.value, s.status]))
  await price.pendingPromise
  off()
  expect(seen).toEqual([
    [null, 'pending'],
    [20, 'idle'],
    [null, 'pending'],
    [40, 'idle']
  ])
  expect(History.events).toEqual([])
})

it('composes writes within a named action and publishes one consistent result', () => {
  const count = new State('count', 0)
  const price = new State('price', 2)
  const total = new Entity(
    'total',
    [count, price],
    ([n, p]) => n.getState()! * p.getState()!
  )
  const seen: (number | null)[] = []
  const stop = total.subscribe((s) => seen.push(s.value))
  const apply = new Mutation('edit', [count, price], ({ count, price }) => {
    count.set(2)
    count.update((n) => n + 1)
    price.set(10)
    count.update((n) => n + 1)
    expect(count.get()).toBe(4)
    expect(count.getState()).toBe(0)
    expect(seen).toEqual([0])
  })
  const start = History.events.length
  apply.getFn()()
  count.set(4)
  count.update((n) => n)
  expect(seen).toEqual([0, 40])
  const frames = History.events.slice(start)
  expect(frames.map((e) => e.origin)).toEqual([
    'mutation',
    'direct',
    'direct',
    'derived'
  ])
  expect(frames.every((e) => e.cause.id === frames[0].cause.id)).toBe(true)
  stop()
})

it('isolates caller references, edits, failed updates and historical objects', () => {
  const record = History.subscribe(() => {})
  const initial = { items: [1] }
  const list = new State('list', initial)
  initial.items.push(99)
  list.get().items.push(99)
  const stop = list.subscribe(() => {})
  const first = History.events.at(-1)!
  const next = { items: [2] }
  list.set(next)
  next.items.push(99)
  const second = History.events.at(-1)!
  let retained!: number[]
  list.update((copy) => {
    retained = copy.items
    copy.items.push(3)
    return copy
  })
  retained.push(99)
  expect(() =>
    list.update((copy) => {
      copy.items.length = 0
      throw new Error('reject')
    })
  ).toThrow('reject')
  expect(first.snapshot.list.value).toEqual({ items: [1] })
  expect(second.snapshot.list.value).toEqual({ items: [2] })
  stop()
  list.mount()
  expect(list.getState()).toEqual({ items: [2, 3] })
  list.unmount()
  record()
})

it('preserves scalar inputs and rejects symbols without changing the value', () => {
  const input = new State<unknown>('input', null)
  const stop = input.subscribe(() => {})
  for (const value of [true, 0, NaN, BigInt(42), '', undefined, null]) {
    input.set(value)
    expect(input.get()).toBe(value)
    expect(input.getState()).toBe(value)
    expect(() => input.update(() => Symbol('unsupported'))).toThrow()
    expect(input.get()).toBe(value)
  }
  stop()
})

it('rejects unsupported inputs before registration or replacement and stays a root', () => {
  expect(() => new State('x', () => 5)).toThrow()
  const x = new State<unknown>('x', 1)
  x.mount()
  expect(() => x.set(Promise.resolve(5))).toThrow()
  expect(x.getState()).toBe(1)
  expect(() => new State('x', 0)).toThrow(/Duplicate/)
  const y = new Entity('y', [], () => 0)
  expect(() => y.addChild(x)).toThrow(/root/)
  expect(x.getParents()).toEqual([])
  expect(y.getChildren()).toEqual([])
  x.unmount()
})

it('delivers null and already-mounted values once and independently releases identical callbacks', () => {
  const value = new State<number | null>('value', null)
  const notify = vi.fn()
  const stop = value.subscribe(notify, 'first')
  expect(notify).toHaveBeenCalledWith({
    value: null,
    status: 'idle',
    error: null
  })
  value.set(4)
  const other = value.subscribe(notify, 'second')
  expect(notify).toHaveBeenCalledTimes(3)
  stop()
  stop()
  expect(value.inspect().listenerCallers).toEqual(['second'])
  expect(value.getTotalMounts()).toBe(1)
  value.set(6)
  expect(notify).toHaveBeenCalledTimes(4)
  other()
  expect(value.isMounted()).toBe(false)
  expect(value.listenerCallers).toEqual([])
})

it('unwinds a subscription whose first emission throws', () => {
  const value = new State('bad', 1)
  expect(() =>
    value.subscribe(() => {
      throw new Error('listener')
    })
  ).toThrow('listener')
  expect(value.isMounted()).toBe(false)
  expect(value.listenerCallers).toEqual([])
})
