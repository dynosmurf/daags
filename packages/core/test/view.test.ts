import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createView, Entity, History, Mutation, State } from '../src'

let stop: () => void
beforeEach(() => {
  stop = History.subscribe(() => {})
})
afterEach(() => {
  stop()
  History.clear()
  Entity.registered = Object.create(null)
  Mutation.registered = []
})

it('shares a consistent snapshot across readers and keeps a live graph while paused', () => {
  const n = new State('n', 1)
  const twice = new Entity('twice', [n], ([x]) => 2 * x.getState()!)
  const add = new Mutation('add', [n], ({ n }, by: number) => {
    n.update((x) => x + by)
    return by
  })
  const view = createView({ n, twice, alias: twice })
  const seen: unknown[] = []
  const a = view.subscribe(({ nodes }) =>
    seen.push([nodes.n.value, nodes.twice.value])
  )
  const b = vi.fn()
  const release = view.subscribe(b)
  expect(twice.getDirectMounts()).toBe(1)
  expect(n.getDirectMounts()).toBe(1)
  const old = History.events.at(-1)!
  expect(view.run(add, 3)).toBe(3)
  expect(seen).toEqual([
    [1, 2],
    [4, 8]
  ])
  const before = History.events.length
  view.select(old)
  expect(() => view.run(add, 5)).toThrow(/read-only/)
  expect(History.events).toHaveLength(before)
  History.push('sync', [n], () => n.set(9))
  expect(twice.getState()).toBe(18)
  expect(seen).toEqual([
    [1, 2],
    [4, 8],
    [1, 2]
  ])
  view.select(null)
  expect(b).toHaveBeenCalledTimes(4)
  expect(seen.at(-1)).toEqual([9, 18])
  release()
  release()
  expect(twice.getDirectMounts()).toBe(1)
  a()
  expect(n.isMounted()).toBe(false)
  expect(n.listenerCallers).toEqual([])
})

it('can inspect an old request without mounting, starting work or leaking late values', async () => {
  const fetch = vi.fn(async () => 12)
  const price = new Entity('rate', [], fetch)
  price.mount()
  const pending = History.events.at(-1)!
  await price.pendingPromise
  const done = History.events.at(-1)!
  price.unmount()
  const late = new State('constructor', 99)
  late.mount()
  const count = History.events.length
  const preview = createView({ price, late })
  preview.select(pending)
  const seen: unknown[] = []
  const off = preview.subscribe(({ nodes }) =>
    seen.push([nodes.price.status, nodes.price.value, nodes.late.value])
  )
  preview.select(done)
  expect(seen).toEqual([
    ['pending', null, null],
    ['idle', 12, null]
  ])
  expect(price.isMounted()).toBe(false)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(History.events).toHaveLength(count)
  preview.select(null)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(seen.at(-1)).toEqual(['pending', null, 99])
  off()
  late.unmount()
})

it('releases failed setup and still delivers updates when a sibling throws', () => {
  const x = new State('x', 1)
  const view = createView({ x })
  const fail = () => {
    throw new Error('render failed')
  }
  expect(() => view.subscribe(fail)).toThrow('render failed')
  expect(x.getTotalMounts()).toBe(0)
  const a = view.subscribe(({ nodes }) => {
    if (nodes.x.value === 2) {
      fail()
    }
  })
  const notify = vi.fn()
  const b = view.subscribe(notify)
  expect(() => x.set(2)).toThrow('render failed')
  expect(notify).toHaveBeenCalledTimes(2)
  a()
  b()
  expect(x.listenerCallers).toEqual([])
})
