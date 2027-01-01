// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { Entity } from '@daags/core'
import { useEntity, useEntityState } from '../src'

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
