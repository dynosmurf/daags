import { afterEach, expect, it, vi } from 'vitest'
import { Entity, History, Mutation, readSnapshot, State } from '../src'

afterEach(() => {
  Entity.registered = Object.create(null)
  Mutation.registered = []
  History.limit = 100
  History.clear()
})

it('retains unread frames across block boundaries, late nodes and recorder disposal', () => {
  const inputs = Array.from({ length: 139 }, (_, n) => new State('q' + n, n))
  const releases = inputs.map((node) => node.subscribe(() => {}))
  const stop = History.subscribe(() => {})
  History.limit = 3
  const retained = []
  for (const n of [0, 63, 64, 65, 127, 128, 138, 0]) {
    inputs[n].update((value) => value + 1)
    retained.push({
      event: History.events.at(-1)!,
      expected: History.capture()
    })
  }
  const late = new State('__proto__', 42)
  late.mount()
  const last = History.events.at(-1)!
  stop()
  History.clear()
  late.unmount()
  releases.forEach((off) => off())
  for (const { event, expected } of retained.reverse()) {
    Object.freeze(event)
    expect(Object.hasOwn(event.snapshot, '__proto__')).toBe(false)
    expect(event.snapshot).toEqual(expected)
    expect(event.snapshot).toBe(event.snapshot)
    expect({ ...event }.snapshot).toBe(event.snapshot)
  }
  expect(Object.hasOwn(last.snapshot, '__proto__')).toBe(true)
  expect(Object.getPrototypeOf(last.snapshot)).toBe(Object.prototype)
  expect(last.snapshot['__proto__'].value).toBe(42)
  expect(structuredClone(last).snapshot).toEqual(last.snapshot)
})

it('keeps independent recorder releases and restarts from current state', () => {
  const node = new State('n', 1)
  node.mount()
  const fn = vi.fn()
  const first = History.subscribe(fn)
  const second = History.subscribe(fn)
  first()
  first()
  node.set(2)
  const before = History.events.at(-1)!
  expect(fn).toHaveBeenCalledTimes(1)
  History.limit = 0
  node.set(3)
  History.limit = 1
  const mark = new Mutation('mark', [], () => {}).getFn()
  mark()
  second()
  expect(before.snapshot.n.value).toBe(2)
  expect(History.events[0].snapshot.n.value).toBe(3)
  node.set(4)
  expect(History.events[0].hasSnapshot).toBe(false)
  node.unmount()
})

it('still dispatches metadata changes to direct EventTarget listeners', () => {
  const fn = vi.fn()
  const target = History.eventEmitter
  try {
    target.addEventListener('event', fn)
    const before = History.getRevision()
    History.clear()
    expect(History.getRevision()).toBe(before + 1)
    expect(fn).toHaveBeenCalledTimes(1)
  } finally {
    target.removeEventListener('event', fn)
  }
})

it('can share immutable results while default entities keep defensive copies', async () => {
  const raw = { items: [{ name: 'before' }] }
  const immutable = Object.freeze({ items: Object.freeze(['a']) })
  const owned = new Entity('owned', [], async () => immutable, {
    immutable: true
  })
  const copied = new Entity('copied', [], () => raw)
  owned.mount()
  copied.mount()
  await owned.pendingPromise
  expect(owned.getState()).toBe(immutable)
  expect(copied.getState()).not.toBe(raw)
  raw.items[0].name = 'after'
  expect(copied.getState()?.items[0].name).toBe('before')
  copied.unmount()
  owned.unmount()
})

it('reads only the selected node and handles imported frames and missing keys', () => {
  const node = new State('amount', 10)
  const stop = History.subscribe(() => {})
  node.mount()
  const frame = History.events.at(-1)!
  const getter = vi.spyOn(frame, 'snapshot', 'get')
  const late = new State('constructor', 12)
  late.mount()
  node.set(20)
  stop()
  expect(readSnapshot(node, frame).value).toBe(10)
  expect(readSnapshot(late, frame).value).toBeNull()
  expect(getter).not.toHaveBeenCalled()
  getter.mockRestore()
  const copy = structuredClone(frame)
  expect(readSnapshot(node, frame).value).toBe(10)
  expect(readSnapshot(late, frame).value).toBeNull()
  expect(frame.snapshot).toBe(frame.snapshot)
  expect(readSnapshot(node, copy).value).toBe(10)
  expect(readSnapshot(late, copy).value).toBeNull()
  late.unmount()
  node.unmount()
})
