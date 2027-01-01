// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Entity, History, Mutation } from '@daags/core'
import { StateGraph } from '../src'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  History.clear()
  History.limit = 100
  Entity.registered = Object.create(null)
  Mutation.registered = []
  vi.useRealTimers()
})

function counter() {
  let value = 0
  const source = new Entity('source', [], () => value)
  const twice = new Entity('twice', [source], () => source.getState()! * 2)
  const run = vi.fn((amount: number) => {
    value += amount
    source.refresh()
  })
  const add = new Mutation('add', [source], (_, amount: number) =>
    run(amount)
  ).getFn()
  twice.mount()
  render(<StateGraph />)
  act(() => {
    // Two independent mutations in the same task, three frames each.
    add(1)
    add(2)
  })
  return { twice, add, run }
}

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const position = () => screen.getByRole<HTMLInputElement>('slider').value
const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

it('plays from a chosen frame at the selected speed without rerunning mutations', () => {
  const { twice, run } = counter()
  fireEvent.click(screen.getAllByRole('button', { name: 'change source' })[1])
  expect(position()).toBe('2')
  expect(button('source').getAttribute('data-active')).toBe('true')
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '2' } })
  click('Play')
  advance(499)
  expect(position()).toBe('2')
  advance(1)
  expect(position()).toBe('3')
  expect(button('twice').getAttribute('data-active')).toBe('true')
  expect(document.querySelector('.dv-link[data-flow="true"]')).toBeTruthy()
  expect(document.querySelector('pre')?.textContent).toBe('2')
  click('Pause')
  advance(3000)
  expect(position()).toBe('3')
  click('Previous frame')
  expect(position()).toBe('2')
  click('Next frame')
  expect(position()).toBe('3')
  expect(twice.getState()).toBe(6)
  expect(run).toHaveBeenCalledTimes(2)
  expect(History.events.filter((e) => e.hasSnapshot)).toHaveLength(6)
})

it('groups by action, exposes the cause, and lets a group start chronological replay', () => {
  counter()
  const groups = screen.getAllByRole('button', {
    name: 'mutation add 3 frames'
  })
  expect(groups).toHaveLength(2)
  fireEvent.click(groups[1])
  expect(groups[1].getAttribute('aria-expanded')).toBe('false')
  expect(screen.getAllByRole('button', { name: 'change twice' })).toHaveLength(
    1
  )
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Play from mutation add' })[1]
  )
  expect(groups[1].getAttribute('aria-expanded')).toBe('true')
  expect(position()).toBe('1')
  expect(screen.getByText('Mutation Details')).toBeTruthy()
  expect(button('source').getAttribute('data-active')).toBe('true')
  advance(1000)
  expect(
    screen.getByRole('button', {
      name: 'change source',
      description: /Direct.*2/
    })
  ).toBeTruthy()
  advance(1000)
  expect(
    screen.getByRole('button', {
      name: 'change twice',
      description: /Derived.*3/
    })
  ).toBeTruthy()
  click('Group by cause')
  expect(
    screen.queryByRole('button', { name: 'mutation add 3 frames' })
  ).toBeNull()
  expect(position()).toBe('3')
  advance(1000)
  expect(position()).toBe('4')
})

it('pauses on manual seeks and returns to live state when requested', () => {
  counter()
  click('Play')
  expect(position()).toBe('1')
  expect(button('Previous frame').hasAttribute('disabled')).toBe(true)
  fireEvent.change(screen.getByRole('slider'), { target: { value: '4' } })
  advance(1200)
  expect(position()).toBe('4')
  click('Play')
  click('Next frame')
  advance(1500)
  expect(position()).toBe('5')
  click('Play')
  click('follow latest')
  expect(button('Live').getAttribute('aria-pressed')).toBe('true')
  expect(position()).toBe('6')
  expect(button('Next frame').hasAttribute('disabled')).toBe(true)
  advance(1000)
  expect(position()).toBe('6')
})

it('stops at the end captured on Play while new events keep arriving', () => {
  const { add, twice } = counter()
  click('Previous frame')
  click('Play')
  advance(700)
  act(() => add(3))
  advance(300)
  expect(position()).toBe('6')
  expect(button('Play')).toBeTruthy()
  advance(2000)
  expect(document.querySelector('pre')?.textContent).toBe('6')
  expect(twice.getState()).toBe(12)
  click('follow latest')
  expect(position()).toBe('9')
  expect(document.querySelector('pre')?.textContent).toBe('12')
})

it('cancels playback when a pinned frame expires or history is cleared', () => {
  const { add } = counter()
  click('Play')
  act(() => {
    History.limit = 2
  })
  advance(1000)
  expect(button('Live')).toBeTruthy()
  expect(position()).toBe('2')
  click('Play')
  act(() => History.clear())
  act(() => add(3))
  advance(2000)
  expect(button('Live')).toBeTruthy()
  expect(position()).toBe('2')
  act(() => {
    History.limit = 0
  })
  expect(button('Play').hasAttribute('disabled')).toBe(true)
  expect(screen.getByText('No snapshots yet.')).toBeTruthy()
  expect(button('source')).toBeTruthy()
})

it('handles an empty graph and a single frame, and cleans up a running timer', () => {
  const view = render(<StateGraph />)
  expect(button('Play').hasAttribute('disabled')).toBe(true)
  act(() => new Mutation('nothing', [], () => {}).getFn()())
  expect(button('Play').hasAttribute('disabled')).toBe(true)
  act(() => new Mutation('again', [], () => {}).getFn()())
  click('Play')
  advance(20)
  expect(vi.getTimerCount()).toBe(1)
  view.unmount()
  expect(vi.getTimerCount()).toBe(0)
})

it('compares values at the cursor, pins a node and resumes following events', () => {
  const { twice } = counter()
  expect(document.querySelector('mark')?.textContent).toBe('6')
  click('Before')
  expect(document.querySelector('pre')?.textContent).toBe('2')
  click('After')
  expect(document.querySelector('pre')?.textContent).toBe('6')
  click('twice')
  click('Previous frame')
  expect(document.querySelector('pre')?.textContent).toBe('2')
  click('Unpin node')
  expect(document.querySelector('pre')?.textContent).toBe('3')
  click('Before')
  expect(document.querySelector('pre')?.textContent).toBe('1')
  expect(twice.getState()).toBe(6)
})

it('keeps the pending and failed frames in one group with visible status', async () => {
  let reject!: (error: Error) => void
  const target = new Entity(
    'load',
    [],
    () =>
      new Promise<number>((_, fail) => {
        reject = fail
      })
  )
  render(<StateGraph />)
  act(() => target.mount())
  await act(async () => {
    reject(new Error('Connection lost'))
    await target.pendingPromise?.catch(() => {})
  })
  expect(button('load').getAttribute('data-status')).toBe('error')
  expect(screen.getByText('Error: Connection lost')).toBeTruthy()
  expect(button('mount load 3 frames')).toBeTruthy()
  click('Previous frame')
  expect(button('load').getAttribute('data-status')).toBe('pending')
  click('Previous frame')
  expect(button('load').getAttribute('data-status')).toBe('idle')
})

it('freezes the live frame and keeps emoji intact when comparing changes', () => {
  let emoji = '🎉'
  const reaction = new Entity('reaction', [], () => emoji)
  render(<StateGraph />)
  act(() => reaction.mount())
  click('Live')
  act(() => {
    emoji = '🎁'
    reaction.refresh()
    emoji = '🎈'
    reaction.refresh()
  })
  expect(document.querySelector('pre')?.textContent).toBe('"🎉"')
  click('Next frame')
  expect(document.querySelector('mark')?.textContent).toBe('🎁')
  click('Before')
  expect(document.querySelector('mark')?.textContent).toBe('🎉')
  click('Next frame')
  expect(document.querySelector('mark')?.textContent).toBe('🎈')
})
