import { Entity, History, Mutation } from '@daags/core'
import { afterEach, expect, it, vi } from 'vitest'
import { createCart } from '../src/cart'
import { bindCart, displayCart } from '../src/presentation'
import { record } from '../src/replay'

afterEach(() => {
  vi.useRealTimers()
  History.clear()
  History.limit = 100
  Entity.registered = Object.create(null)
  Mutation.registered = []
})

it('runs the cart without a renderer, including the quantity limits', async () => {
  const quote = vi.fn(async (amount: number) => (amount >= 54 ? 0 : 5))
  const { quantity, total, shipping, adjust, push } = createCart(quote)
  const edit = adjust.getFn()
  const seen: unknown[] = []
  const off = total.subscribe(({ status, value }) => {
    if (status === 'idle') {
      seen.push(value)
    }
  })
  await shipping.pendingPromise
  edit(-2)
  edit(8)
  edit(0.5)
  expect(quote).toHaveBeenCalledTimes(1)
  edit(1)
  await shipping.pendingPromise
  push()
  await shipping.pendingPromise
  expect(seen).toEqual([41, 54, 72])
  expect(quote.mock.calls).toEqual([[36], [54], [72]])
  off()
  expect(quantity.isMounted()).toBe(false)
})

it('shares requests, preserves the playback endpoint, and accepts new pushes while paused', async () => {
  vi.useFakeTimers()
  const cart = bindCart()
  const playback = record(cart.view, () => {})
  const totals = ['', '', '']
  const release = totals.map((_, i) =>
    cart.view.subscribe((snapshot) => {
      totals[i] = displayCart(snapshot).total
    })
  )
  await vi.advanceTimersByTimeAsync(720)
  expect(totals).toEqual(Array(3).fill('$41.00'))
  cart.adjust(1)
  expect(totals).toEqual(Array(3).fill('Calculating…'))
  await vi.advanceTimersByTimeAsync(720)
  expect(totals).toEqual(Array(3).fill('$54.00'))
  const endpoint = History.events.at(-1)
  playback.toggle()
  expect(totals).toEqual(Array(3).fill('$41.00'))
  expect(() => cart.adjust(1)).toThrow(/read-only/)
  cart.push()
  await vi.runAllTimersAsync()
  expect(cart.view.frame).toBe(endpoint)
  expect(totals).toEqual(Array(3).fill('$54.00'))
  playback.seek()
  expect(totals).toEqual(Array(3).fill('$72.00'))
  expect(cart.live()).toEqual({ quantity: 4, requests: 3 })
  playback.dispose()
  release.forEach((off) => off())
  expect(Entity.registered.shipping.isMounted()).toBe(false)
})

it('drops an expired cursor and stops playback on disposal', async () => {
  vi.useFakeTimers()
  const cart = bindCart()
  const playback = record(cart.view, () => {})
  const off = cart.view.subscribe(() => {})
  await vi.runAllTimersAsync()
  cart.adjust(1)
  await vi.runAllTimersAsync()
  playback.toggle()
  expect(cart.view.frame?.type).toBe('mutation')
  History.limit = 1
  expect(cart.view.frame).toBeNull()
  await vi.runAllTimersAsync()
  expect(cart.view.frame).toBeNull()
  History.limit = 100
  cart.push()
  await vi.runAllTimersAsync()
  playback.toggle()
  expect(cart.view.frame?.origin).toBe('push')
  playback.dispose()
  playback.dispose()
  await vi.runAllTimersAsync()
  expect(cart.view.frame).toBeNull()
  expect(cart.live().requests).toBe(3)
  off()
})

it('ignores older responses and replays a failed quote without retrying it', async () => {
  const work: {
    resolve: (fee: number) => void
    reject: (reason: Error) => void
  }[] = []
  const cart = bindCart(
    () => new Promise((resolve, reject) => work.push({ resolve, reject }))
  )
  const playback = record(cart.view, () => {})
  let total = ''
  const off = cart.view.subscribe((s) => {
    total = displayCart(s).total
  })
  work[0].reject(new Error('offline'))
  await Promise.resolve()
  expect(total).toBe('Unavailable')
  const failed = History.events.at(-1)
  cart.adjust(1)
  cart.adjust(1)
  work[2].resolve(0)
  await Promise.resolve()
  expect(total).toBe('$72.00')
  playback.seek(failed)
  work[1].resolve(10)
  await Promise.resolve()
  expect(total).toBe('Unavailable')
  playback.seek()
  expect(total).toBe('$72.00')
  expect(work).toHaveLength(3)
  playback.dispose()
  off()
})

it('coalesces live paints, keeps all frames, and cancels queued work after disposal', async () => {
  const cart = bindCart(() => new Promise<number>(() => {}))
  const paint = vi.fn()
  const playback = record(cart.view, paint)
  const stop = cart.view.subscribe(() => {})
  await Promise.resolve()
  paint.mockClear()
  const start = History.events.length
  cart.adjust(1)
  cart.adjust(1)
  await Promise.resolve()
  const changes = History.events.slice(start)
  expect(changes.filter((event) => event.type === 'mutation')).toHaveLength(2)
  expect(paint).toHaveBeenCalledTimes(1)
  expect(paint.mock.calls[0][0].events.slice(-changes.length)).toEqual(changes)
  cart.adjust(1)
  playback.dispose()
  await Promise.resolve()
  expect(paint).toHaveBeenCalledTimes(1)
  stop()
})
