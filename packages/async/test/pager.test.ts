import { History, readSnapshot } from '@daags/core'
import { expect, it, vi } from 'vitest'
import { createPager } from '../src'
import { deferred } from './setup'

it('accumulates both ends, shares committed pages and stops at absent cursors', async () => {
  const page = { start: 0, rows: ['first'] }
  const load = vi.fn(async (start: number) =>
    start === 0 ? page : { start, rows: [] }
  )
  const pager = createPager('archive', {
    initial: 0,
    load,
    previous: ({ start }) => (start > -1 ? start - 1 : undefined),
    next: ({ start }) => (start < 1 ? start + 1 : undefined)
  })
  pager.state.mount()
  const stop = History.subscribe(() => {})
  expect(await pager.load()).toBe(true)
  const frame = History.events.at(-1)!
  const first = pager.state.getState()!.pages[0]
  page.rows.push('outside change')
  expect(await pager.load('previous')).toBe(true)
  expect(await pager.load('previous')).toBe(false)
  expect(await pager.load()).toBe(true)
  expect(await pager.load()).toBe(false)
  expect(load.mock.calls.map(([cursor]) => cursor)).toEqual([0, -1, 1])
  const state = pager.state.getState()!
  expect(state.pages.map((p) => p.start)).toEqual([-1, 0, 1])
  expect(state.pages[1]).toBe(first)
  expect(state).toMatchObject({ hasPrevious: false, hasNext: false })
  expect(readSnapshot(pager.state, frame).value?.pages).toEqual([
    { start: 0, rows: ['first'] }
  ])
  const chain = History.events.filter((e) => e.cause === frame.cause)
  expect(chain.map((e) => e.origin)).toEqual([
    'mutation',
    'request',
    'direct',
    'response',
    'direct'
  ])
  stop()
  pager.state.unmount()
})

it('rejects overlapping loads and retries the failed cursor without losing earlier rows', async () => {
  const held = deferred<string>()
  const load = vi.fn(
    (cursor: string): Promise<string> =>
      cursor ? held.promise : Promise.resolve('one')
  )
  const pager = createPager('items', { initial: '', load, next: () => 'more' })
  pager.state.mount()
  await pager.load()
  const pending = pager.load()
  expect(await pager.load()).toBe(false)
  expect(pager.state.getState()).toMatchObject({
    status: 'pending',
    pages: ['one']
  })
  held.reject(Error('offline'))
  expect(await pending).toBe(false)
  expect(pager.state.getState()).toMatchObject({
    status: 'error',
    pages: ['one']
  })
  load.mockResolvedValueOnce('two')
  expect(await pager.load()).toBe(true)
  expect(load.mock.calls.map(([c]) => c)).toEqual(['', 'more', 'more'])
  expect(pager.state.getState()).toMatchObject({
    status: 'idle',
    error: null,
    pages: ['one', 'two']
  })
  pager.state.unmount()
})

it.each([true, false])(
  'ignores stale work after reset (reject = %s)',
  async (reject) => {
    const old = deferred<number>()
    const fresh = deferred<number>()
    const load = vi.fn((cursor: number, signal: AbortSignal) => {
      expect(signal.aborted).toBe(false)
      return cursor === 1 ? old.promise : fresh.promise
    })
    const pager = createPager('feed', {
      initial: 1,
      load,
      next: () => undefined
    })
    pager.state.mount()
    const pending = pager.load()
    pager.reset(10)
    expect(load.mock.calls[0][1].aborted).toBe(true)
    const next = pager.load()
    if (reject) {
      old.reject(Error('late error'))
    } else {
      old.resolve(1)
    }
    expect(await pending).toBe(false)
    expect(pager.state.getState()).toMatchObject({
      status: 'pending',
      pages: [],
      error: null
    })
    fresh.resolve(10)
    expect(await next).toBe(true)
    expect(pager.state.getState()!.pages).toEqual([10])
    pager.reset()
    expect(pager.state.getState()!.pages).toEqual([])
    expect(load.mock.calls[1][1].aborted).toBe(false)
    pager.state.unmount()
  }
)
