import { expect, it, vi } from 'vitest'
import { effectScope, isProxy, isReadonly } from 'vue'
import { Entity, State, createView } from '@daags/core'
import { useEntity, useEntityState, useView } from '../src'

it('keeps DAAGS object identity, updates Vue and releases the branch on scope disposal', () => {
  const user = new State('user', { name: 'Alex' })
  const scope = effectScope()
  const name = scope.run(() => useEntity(user))!
  expect(isProxy(name.value)).toBe(false)
  expect(name.value).toBe(user.getState())
  user.set({ name: 'Ryan' })
  expect(name.value?.name).toBe('Ryan')
  scope.stop()
  expect(user.isMounted()).toBe(false)
  expect(user.listenerCallers).toEqual([])
})

it('keeps pending, error and retry transitions visible', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(4)
  const rate = new Entity('rate', [], fetch)
  const scope = effectScope()
  const status = scope.run(() => useEntityState(rate))!
  expect(isReadonly(status)).toBe(true)
  expect(status.value.status).toBe('pending')
  await expect(rate.pendingPromise).rejects.toThrow('offline')
  expect(status.value.status).toBe('error')
  rate.refresh()
  await rate.pendingPromise
  expect(status.value).toEqual({ status: 'idle', value: 4, error: null })
  scope.stop()
  expect(rate.getTotalMounts()).toBe(0)
})

it('supports a shared view and refuses to leak a subscription outside a scope', () => {
  const count = new State('count', 1)
  const view = createView({ count })
  expect(() => useView(view)).toThrow(/scope/)
  expect(count.isMounted()).toBe(false)
  const scope = effectScope()
  const cart = scope.run(() => useView(view))!
  count.update((n) => n + 1)
  expect(cart.value.nodes.count.value).toBe(2)
  scope.stop()
  expect(count.isMounted()).toBe(false)
})
