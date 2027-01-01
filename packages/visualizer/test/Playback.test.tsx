// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Entity, History, Mutation } from '@daags/core'
import { StateGraph } from '../src'

beforeEach(() => {
  vi.useFakeTimers()
  // Happy DOM's performance clock runs independently of Vitest timers.
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
})

afterEach(() => {
  cleanup()
  History.clear()
  History.limit = 100
  Entity.registered = Object.create(null)
  Mutation.registered = []
  vi.restoreAllMocks()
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

it('can use recorded gaps, pause partway and change speed during a long gap', () => {
  render(<StateGraph />)
  const mark = () => act(() => History.push('update', [], () => {}))
  mark()
  advance(400)
  mark()
  advance(4700)
  mark()
  click('Real time')
  expect(button('Real time').getAttribute('aria-pressed')).toBe('true')
  click('Play')
  expect(screen.getByText('+400 ms')).toBeTruthy()
  advance(130)
  click('Pause')
  advance(5000)
  click('Play')
  advance(269)
  expect(position()).toBe('1')
  advance(1)
  expect(position()).toBe('2')
  advance(700)
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '2' } })
  advance(1000)
  mark()
  advance(999)
  expect(position()).toBe('2')
  advance(1)
  expect(position()).toBe('3')
  expect(button('Play')).toBeTruthy()
  expect(History.events).toHaveLength(4)
  // Time spent stopped at the old end must not consume the next gap.
  advance(8000)
  click('Play')
  const [, , third, fourth] = History.events
  const delay = (fourth.timestamp - third.timestamp) / 2
  advance(delay - 1)
  expect(position()).toBe('3')
  advance(1)
  expect(position()).toBe('4')
})

it('keeps simultaneous frames ordered and resets the clock on timing changes or seeks', () => {
  counter()
  click('Real time')
  click('Play')
  expect(position()).toBe('1')
  advance(0)
  expect(position()).toBe('2')
  click('Real time')
  advance(999)
  expect(position()).toBe('2')
  click('Next frame')
  click('Play')
  advance(999)
  expect(position()).toBe('3')
  advance(1)
  expect(position()).toBe('4')
})

it('follows the matching request across pushes and out-of-order operations', async () => {
  let value = 0
  const messages = new Entity('messages', [], () => value)
  messages.mount()
  render(<StateGraph />)
  let finish!: () => void
  const slow = new Promise<void>((resolve) => {
    finish = resolve
  })
  let task!: Promise<void>
  act(() => {
    task = History.request('send', [messages], () => slow)
  })
  expect(screen.getByText('No outcome recorded')).toBeTruthy()
  advance(70)
  act(() => {
    History.push('reply', [messages], () => {
      value++
      messages.refresh()
    })
  })
  await act(async () => {
    await History.request('send', [messages], async () => 1)
  })
  advance(230)
  await act(async () => {
    finish()
    await task
  })
  const trace = () => document.querySelector('.dv-trace')!
  expect(trace().textContent).toContain('300 ms')
  const id = History.events.at(-1)!.request!.id
  expect(trace().textContent).toContain('Response #' + id)
  click('Go to request')
  expect(position()).toBe('1')
  expect(trace().textContent).toContain('Request #' + id)
  click('Go to response')
  expect(position()).toBe('6')
  click('push reply')
  expect(trace().getAttribute('data-kind')).toBe('push')
  expect(button('messages').getAttribute('data-active')).toBe('true')
  expect(document.querySelector('pre')?.textContent).toBe('0')
  click('Next frame')
  expect(document.querySelector('pre')?.textContent).toBe('1')
  act(() => {
    History.limit = 1
  })
  expect(screen.getByText('Request outside history')).toBeTruthy()
  expect(trace().textContent).toContain('300 ms')
  expect(screen.queryByRole('button', { name: 'Go to request' })).toBeNull()
})

it('synchronizes the app only when opted in and releases it on live, expiry, clear and close', () => {
  let value = 0
  const item = new Entity('item', [], () => ++value)
  item.mount()
  const onReplayFrame = vi.fn()
  const view = render(<StateGraph onReplayFrame={onReplayFrame} />)
  const current = () => onReplayFrame.mock.lastCall?.[0]
  act(() => {
    item.refresh()
    item.refresh()
    item.refresh()
  })
  const [one, two, three] = History.events.filter((event) => event.hasSnapshot)
  click('Previous frame')
  expect(current()).toBeNull()
  expect(button('Replay app').getAttribute('aria-pressed')).toBe('false')
  click('Replay app')
  expect(current()).toBe(two)
  click('Previous frame')
  expect(current()).toBe(one)
  click('Play')
  advance(1000)
  expect(current()).toBe(two)
  click('Pause')
  act(() => item.refresh())
  expect(current()).toBe(two)
  click('Replay app')
  expect(current()).toBeNull()
  expect(position()).toBe('2')
  click('Replay app')
  click('Next frame')
  expect(current()).toBe(three)
  click('follow latest')
  expect(current()).toBeNull()
  click('Live')
  expect(current().snapshot.item.value).toBe(item.getState())
  act(() => {
    History.limit = 1
    item.refresh()
  })
  expect(current()).toBeNull()
  click('Live')
  expect(current()).toBeTruthy()
  act(() => History.clear())
  expect(current()).toBeNull()
  act(() => item.refresh())
  click('Live')
  expect(current()).toBeTruthy()
  view.unmount()
  expect(current()).toBeNull()
})

it('keeps a standalone inspector graph-only without an app replay listener', () => {
  counter()
  expect(screen.queryByRole('button', { name: 'Replay app' })).toBeNull()
})

it('reports cursor changes without resetting replay when the parent supplies a new callback', () => {
  const first = vi.fn()
  const second = vi.fn()
  const view = render(<StateGraph onReplayFrame={(frame) => first(frame)} />)
  act(() => History.push('update', [], () => {}))
  click('Replay app')
  click('Live')
  expect(first).toHaveBeenLastCalledWith(History.events.at(-1))
  first.mockClear()
  view.rerender(<StateGraph onReplayFrame={(frame) => second(frame)} />)
  expect(first).not.toHaveBeenCalled()
  expect(second).not.toHaveBeenCalled()
  view.unmount()
  expect(second).toHaveBeenCalledWith(null)
})
