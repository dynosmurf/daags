import { Entity, History, State } from '@daags/core'
import { expect, it, vi } from 'vitest'
import { connectPush } from '../src'
import './setup'

it('shares one source, ignores late events and records each delivery under its own cause', () => {
  const state = new State('rows', 0)
  const count = new Entity('count', [state], ([s]) => s.getState())
  const close = vi.fn()
  const open = vi.fn<[(n: number) => void], () => void>(() => close)
  const stop = connectPush('inbox', state, open, (n, change) => n + change)
  expect(open).not.toHaveBeenCalled()
  count.mount()
  state.mount()
  const send = open.mock.calls[0][0]
  send(3)
  expect(open).toHaveBeenCalledTimes(1)
  expect(count.getState()).toBe(3)
  expect(History.events.at(-1)?.cause).toMatchObject({
    key: 'inbox',
    type: 'push'
  })
  state.unmount()
  expect(close).not.toHaveBeenCalled()
  count.unmount()
  expect(close).toHaveBeenCalledTimes(1)
  send(2)
  state.mount()
  send(5)
  expect(state.get()).toBe(3)
  open.mock.calls[1][0](4)
  expect(state.get()).toBe(7)
  stop()
  stop()
  open.mock.calls[1][0](1)
  state.unmount()
  state.mount()
  expect(open).toHaveBeenCalledTimes(2)
  expect(close).toHaveBeenCalledTimes(2)
  expect(History.events.filter((e) => e.origin === 'push')).toHaveLength(2)
  expect(state.get()).toBe(7)
  state.unmount()
})

it('releases a synchronous source if its first delivery removes the view', () => {
  const state = new State('count', 0)
  state.mount()
  state.onChange(() => state.unmount())
  const close = vi.fn()
  const stop = connectPush(
    'incoming',
    state,
    (send: (n: number) => void) => {
      send(1)
      send(2)
      return close
    },
    (_, n) => n
  )
  expect(state.isMounted()).toBe(false)
  expect(state.get()).toBe(1)
  expect(close).toHaveBeenCalledTimes(1)
  stop()
  expect(close).toHaveBeenCalledTimes(1)
})

it('detaches a failed initial connection from an already mounted target', () => {
  const target = new State('target', 1)
  target.mount()
  const open = vi.fn(() => {
    throw Error('disconnected')
  })
  expect(() => connectPush('source', target, open, (s) => s)).toThrow(
    'disconnected'
  )
  target.unmount()
  target.mount()
  expect(open).toHaveBeenCalledTimes(1)
  target.unmount()
})
