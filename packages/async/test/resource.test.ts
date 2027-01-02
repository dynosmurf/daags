import { Entity, History, State } from '@daags/core'
import { expect, it, vi } from 'vitest'
import { resource } from '../src'
import { deferred } from './setup'

it('settles an equal refresh without a new value and recovers from a failed comparison', async () => {
  let version = 1
  const failure = Error('bad version')
  const data = resource('data', [], async () => ({ version }), {
    keepPrevious: true,
    equals(a, b) {
      if (b.version < 0) {
        throw failure
      }
      return a.version === b.version
    }
  })
  const compute = vi.fn(() => data.getState()!.version)
  const child = new Entity('child', [data], compute)
  child.mount()
  await data.pendingPromise
  const first = data.getState()
  data.refresh()
  expect(child.getSnapshot().status).toBe('pending')
  await data.pendingPromise
  expect(data.getState()).toBe(first)
  expect(child.getSnapshot().status).toBe('idle')
  expect(compute).toHaveBeenCalledTimes(1)
  version = -1
  data.refresh()
  await data.pendingPromise
  expect(child.getSnapshot().error).toBe(failure)
  version = 2
  data.refresh()
  await data.pendingPromise
  expect(child.getSnapshot()).toEqual({ status: 'idle', value: 2, error: null })
  child.unmount()
})

it('shares one active read and aborts on the last release, including a batched remount', async () => {
  const signals: AbortSignal[] = []
  const work = deferred<number>()
  const node = resource('data', [], (_, signal) => {
    signals.push(signal)
    return work.promise
  })
  const one = node.subscribe(() => {})
  const two = node.subscribe(() => {})
  one()
  expect(signals).toHaveLength(1)
  expect(signals[0].aborted).toBe(false)
  Entity.batch(() => {
    two()
    node.mount()
  })
  expect(signals).toHaveLength(2)
  expect(signals[0].aborted).toBe(true)
  expect(signals[1].aborted).toBe(false)
  node.unmount()
  expect(signals[1].aborted).toBe(true)
  work.resolve(5)
  await work.promise
  expect(node.getState()).toBeNull()
})

it('aborts a stale branch, gates dependent work, and clears old values across sessions', async () => {
  const id = new State<string | null>('user', 'A')
  const requests = [deferred<string>(), deferred<string>(), deferred<string>()]
  let n = 0
  const profile = resource(
    'profile',
    [id],
    ([user]) => user.getState() && requests[n++].promise
  )
  const first = deferred<number>()
  const load = vi.fn((name: string, signal: AbortSignal) =>
    name === 'A' && !signal.aborted ? first.promise : Promise.resolve(8)
  )
  const items = resource('items', [profile], ([user], signal) => {
    const name = user.getState()
    return name ? load(name, signal) : null
  })
  items.mount()
  expect(load).not.toHaveBeenCalled()
  requests[0].resolve('A')
  await profile.pendingPromise
  expect(load).toHaveBeenCalledTimes(1)
  id.set('B')
  expect(load.mock.calls[0][1].aborted).toBe(true)
  expect(profile.getSnapshot()).toMatchObject({
    status: 'pending',
    value: null
  })
  requests[1].resolve('B')
  await profile.pendingPromise
  await items.pendingPromise
  expect(items.getState()).toBe(8)
  const end = History.events.at(-1)
  first.resolve(1)
  await first.promise
  expect(History.events.at(-1)).toBe(end)
  id.set('C')
  expect(items.getState()).toBeNull()
  requests[2].reject(Error('denied'))
  await requests[2].promise.catch(() => {})
  expect(items.getSnapshot()).toMatchObject({ status: 'error', value: null })
  id.set(null)
  expect(items.getSnapshot()).toEqual({
    status: 'idle',
    value: null,
    error: null
  })
  expect(load).toHaveBeenCalledTimes(2)
  items.unmount()
})

it('recomputes when a blocked parent recovers with an equal value', async () => {
  const parent = new Entity('parent', [], async () => 1)
  const read = vi.fn(() => 7)
  const child = resource('child', [parent], read)
  child.mount()
  await parent.pendingPromise
  expect(child.getState()).toBe(7)
  parent.refresh()
  expect(child.getState()).toBeNull()
  await parent.pendingPromise
  expect(child.getState()).toBe(7)
  expect(read).toHaveBeenCalledTimes(2)
  child.unmount()
})

it('can retain previous data and never aborts an already settled request', async () => {
  const signals: AbortSignal[] = []
  const pending = deferred<string>()
  const node = resource(
    'result',
    [],
    (_, signal) => {
      signals.push(signal)
      return signals.length === 1 ? Promise.resolve('old') : pending.promise
    },
    { keepPrevious: true }
  )
  node.mount()
  await node.pendingPromise
  node.refresh()
  expect(node.getState()).toBe('old')
  expect(signals[0].aborted).toBe(false)
  node.refresh()
  expect(signals[1].aborted).toBe(true)
  pending.reject(Error('failed'))
  await pending.promise.catch(() => {})
  expect(node.getSnapshot()).toMatchObject({ value: 'old', status: 'error' })
  node.unmount()
  expect(signals[2].aborted).toBe(false)
})

it('tolerates a synchronous release from inside a loader or abort handler', async () => {
  const work = deferred<number>()
  const aborted = vi.fn()
  const node = resource('self', [], (_, signal) => {
    signal.addEventListener('abort', aborted)
    node.unmount()
    return work.promise
  })
  node.mount()
  expect(aborted).toHaveBeenCalledTimes(1)
  const load = vi.fn((_: [], signal: AbortSignal) => {
    signal.addEventListener('abort', () => other.unmount())
    return work.promise
  })
  const other = resource('other', [], load)
  other.mount()
  other.refresh()
  expect(load).toHaveBeenCalledTimes(1)
  expect(other.isMounted()).toBe(false)
  work.reject(Error('ignored'))
  await work.promise.catch(() => {})
})

it('settling a discarded request cannot detach the current cancellation signal', async () => {
  const old = deferred<number>()
  const next = deferred<number>()
  const signals: AbortSignal[] = []
  const node = resource('search', [], (_, signal) => {
    signals.push(signal)
    return signals.length === 1 ? old.promise : next.promise
  })
  node.mount()
  node.refresh()
  old.reject(Error('obsolete'))
  await old.promise.catch(() => {})
  expect(node.getSnapshot().status).toBe('pending')
  node.unmount()
  expect(signals.every((signal) => signal.aborted)).toBe(true)
  next.resolve(2)
  await next.promise
})
