import { History, State } from '@daags/core'
import { expect, it, vi } from 'vitest'
import { createAutosave } from '../src'
import { deferred } from './setup'

function editor() {
  vi.useFakeTimers()
  const state = new State('draft', {
    draft: 'a',
    base: 'a',
    version: 1,
    saving: false,
    error: false
  })
  const replies = [deferred<number>(), deferred<number>()]
  let count = 0
  const save = vi.fn<[{ from: number; text: string }], Promise<number>>(
    () => replies[count++].promise
  )
  const queue = createAutosave('patch', state, {
    delayMs: 20,
    prepare: (s) =>
      s.draft === s.base ? undefined : { from: s.version, text: s.draft },
    started: (s) => ({ ...s, saving: true, error: false }),
    save,
    received: (s, version, patch) => ({
      ...s,
      base: patch.text,
      version,
      saving: false
    }),
    failed: (s) => ({ ...s, saving: false, error: true })
  })
  const edit = (draft: string) => state.update((s) => ({ ...s, draft }))
  return { queue, state, save, edit, replies }
}

it('debounces, serializes and compensates an undo against the acknowledged version', async () => {
  const { queue, state, save, edit, replies } = editor()
  const stop = queue.start()
  edit('ab')
  await vi.advanceTimersByTimeAsync(15)
  edit('abc')
  await vi.advanceTimersByTimeAsync(19)
  expect(save).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(save).toHaveBeenCalledWith({ from: 1, text: 'abc' })
  expect(state.get().saving).toBe(true)
  edit('abd')
  edit('a')
  expect(await queue.saveNow()).toBe(false)
  await vi.advanceTimersByTimeAsync(100)
  expect(save).toHaveBeenCalledTimes(1)
  replies[0].resolve(2)
  await vi.advanceTimersByTimeAsync(20)
  expect(save).toHaveBeenLastCalledWith({ from: 2, text: 'a' })
  replies[1].resolve(3)
  await vi.advanceTimersByTimeAsync(100)
  expect(state.get()).toMatchObject({
    draft: 'a',
    base: 'a',
    version: 3,
    saving: false
  })
  expect(save).toHaveBeenCalledTimes(2)
  const requests = History.events.filter((e) => e.origin === 'request')
  expect(requests).toHaveLength(2)
  for (const request of requests) {
    expect(
      History.events
        .filter((e) => e.cause === request.cause)
        .map((e) => e.origin)
    ).toEqual(['request', 'direct', 'response', 'direct'])
  }
  stop()
})

it('stops on failure and retries with the latest draft', async () => {
  const { queue, state, edit, save, replies } = editor()
  const stop = queue.start()
  edit('b')
  const first = queue.saveNow()
  edit('c')
  replies[0].reject(Error('offline'))
  expect(await first).toBe(false)
  expect(state.get()).toMatchObject({ draft: 'c', version: 1, error: true })
  await vi.advanceTimersByTimeAsync(200)
  expect(save).toHaveBeenCalledTimes(1)
  const second = queue.saveNow()
  expect(save).toHaveBeenLastCalledWith({ from: 1, text: 'c' })
  replies[1].resolve(2)
  expect(await second).toBe(true)
  expect(state.get()).toMatchObject({ draft: 'c', version: 2, error: false })
  stop()
})

it('shares a timer and preserves a pending acknowledgement after the last release', async () => {
  const { queue, state, edit, save, replies } = editor()
  const first = queue.start()
  const second = queue.start()
  first()
  first()
  edit('b')
  await vi.advanceTimersByTimeAsync(20)
  expect(save).toHaveBeenCalledTimes(1)
  edit('c')
  second()
  expect(state.isMounted()).toBe(false)
  replies[0].resolve(2)
  await vi.advanceTimersByTimeAsync(100)
  expect(state.get()).toMatchObject({ draft: 'c', base: 'b', version: 2 })
  expect(save).toHaveBeenCalledTimes(1)
  const stop = queue.start()
  await vi.advanceTimersByTimeAsync(10)
  stop()
  await vi.advanceTimersByTimeAsync(20)
  expect(save).toHaveBeenCalledTimes(1)
})
