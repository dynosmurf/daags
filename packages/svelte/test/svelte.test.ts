import { expect, it } from 'vitest'
import { derived, get } from 'svelte/store'
import { State, createView } from '@daags/core'
import { entityStore, toStore } from '../src'

it('exposes a read-only Svelte store with an immediate snapshot and balanced mounts', () => {
  const n = new State('n', 1)
  const store = toStore(n)
  expect('set' in store).toBe(false)
  expect(get(store)).toEqual({ status: 'idle', value: 1, error: null })
  expect(n.isMounted()).toBe(false)
  const doubled = derived(entityStore(n), (value) => value! * 2)
  const seen: number[] = []
  const stop = doubled.subscribe((value) => seen.push(value))
  n.set(5)
  expect(seen).toEqual([2, 10])
  stop()
  expect(n.getTotalMounts()).toBe(0)
})

it('selects a value from a shared view and releases failed subscriptions', () => {
  const name = new State('name', 'Ryan')
  const view = createView({ name })
  const text = toStore(view, ({ nodes }) => nodes.name.value)
  expect(get(text)).toBe('Ryan')
  const bad = toStore(view, () => {
    throw new Error('projection')
  })
  expect(() => get(bad)).toThrow('projection')
  expect(name.listenerCallers).toEqual([])
  expect(name.isMounted()).toBe(false)
})
