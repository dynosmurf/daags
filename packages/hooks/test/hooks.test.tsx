// @vitest-environment happy-dom
import { useSubscription } from '../src/hooks'
import { expect, it, vi } from 'vitest'
import { act, render, renderHook } from '@testing-library/react'
import { Entity, Mutation, State } from '@daags/core'
import { useEntity, useEntityState, useMutation } from '../src'

it('updates a writable root with a typed mutation and restores it on remount', () => {
  const count = new State('quantity', 2)
  const adjust = new Mutation('adjust', [count], ({ quantity }, by: number) => {
    quantity.update((n) => n + by)
  })
  const rendered = renderHook(() => ({
    count: useEntity(count),
    adjust: useMutation(adjust)
  }))
  act(() => rendered.result.current.adjust(3))
  expect(rendered.result.current.count).toBe(5)
  rendered.unmount()
  expect(count.getTotalMounts()).toBe(0)
  const reopened = renderHook(() => useEntity(count))
  expect(reopened.result.current).toBe(5)
  reopened.unmount()
})

it('moves the subscription when the entity prop changes', () => {
  const a: Entity<string, string> = new Entity('a', [], () => 'A')
  const b = new Entity('b', [], () => 'B')
  const { result, rerender, unmount } = renderHook(
    (entity: Entity<string, string>) => useEntity(entity),
    { initialProps: a }
  )
  expect(result.current).toBe('A')
  rerender(b)
  expect(result.current).toBe('B')
  expect([a.getDirectMounts(), b.getDirectMounts()]).toEqual([0, 1])
  unmount()
  expect(b.isMounted()).toBe(false)
})

it('exposes loading, errors and recovery without requiring a new value', async () => {
  let offline = true
  const data = new Entity('data', [], async () => {
    if (offline) {
      throw new Error('offline')
    }
    return null
  })
  const { result, unmount } = renderHook(() => useEntityState(data))
  expect(result.current.status).toBe('pending')
  await act(async () => {})
  expect(result.current.status).toBe('error')
  offline = false
  await act(async () => data.refresh())
  expect(result.current).toEqual({ value: null, status: 'idle', error: null })
  unmount()
})

it('releases the subscription if a pending observer throws during setup', async () => {
  const source = new Entity('source', [], () => 5)
  const child = new Entity('child', [source], async () => source.getState())
  child.onChange(() => {
    if (child.pendingPromise) {
      throw new Error('observer failed')
    }
  })
  const { result, unmount } = renderHook(() => useSubscription(child))
  const notify = vi.fn()
  expect(() => result.current(notify)).toThrow('observer failed')
  unmount()
  await Promise.resolve()
  expect(child.getDirectMounts()).toBe(0)
  expect(source.getTotalMounts()).toBe(0)
  expect(child.listenerCallers).toHaveLength(1)
  expect(child.getState()).toBeNull()
})

it('keeps the component name in inspector metadata across rerenders', () => {
  const item = new Entity('item', [], () => 1)
  function NamedWidget() {
    return <output>{useEntity(item)}</output>
  }
  const view = render(<NamedWidget />)
  view.rerender(<NamedWidget />)
  expect(item.inspect().listenerCallers).toEqual(['NamedWidget'])
  view.unmount()
  expect(item.inspect().listenerCallers).toEqual([])
})
