// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Entity, History, Mutation, type HistoryEvent } from '@daags/core'
import {
  ReplayBoundary,
  useEntity,
  useEntityState,
  useMutation,
  useReplayFrame
} from '../src'

let unsubscribe: () => void
beforeEach(() => {
  History.clear()
  unsubscribe = History.subscribe(() => {})
})

afterEach(() => {
  cleanup()
  unsubscribe()
  History.clear()
  Entity.registered = Object.create(null)
  Mutation.registered = []
  vi.restoreAllMocks()
})

it('shows independent frames without rewinding live values, drafts or subscriptions', () => {
  let value = 1
  const source = new Entity('value', [], () => value)
  const refresh = () =>
    act(() => {
      value++
      source.refresh()
    })
  function Panel() {
    const number = useEntity(source)
    const mode = useReplayFrame() ? 'preview' : 'live'
    return (
      <div>
        <output data-testid={mode}>{number}</output>
        <input aria-label={mode + ' draft'} />
      </div>
    )
  }
  const app = (frame: HistoryEvent | null) => (
    <ReplayBoundary frame={frame}>
      <Panel />
    </ReplayBoundary>
  )
  const view = render(app(null))
  const draft = screen.getByLabelText('live draft')
  fireEvent.change(draft, { target: { value: 'unsent' } })
  const one = History.events.at(-1)!
  refresh()
  const two = History.events.at(-1)!
  const count = History.events.length
  view.rerender(app(one))
  expect(screen.getByTestId('preview').textContent).toBe('1')
  expect(screen.getByTestId('live').textContent).toBe('2')
  expect(source.getState()).toBe(2)
  expect(source.getTotalMounts()).toBe(1)
  expect(source.inspect().listenerCallers).toHaveLength(1)
  expect(History.events).toHaveLength(count)
  refresh()
  expect(screen.getByTestId('preview').textContent).toBe('1')
  expect(screen.getByTestId('live').textContent).toBe('3')
  view.rerender(app(two))
  expect(screen.getByTestId('preview').textContent).toBe('2')
  view.rerender(app(null))
  expect(screen.queryByTestId('preview')).toBeNull()
  expect(screen.getByDisplayValue('unsent')).toBe(draft)
  expect(History.events).toHaveLength(count + 1)
  view.unmount()
  expect(source.getTotalMounts()).toBe(0)
})

it('replays a pending and failed read without mounting, evaluating or falling back to live data', async () => {
  const fail = new Error('offline')
  const load = vi.fn(async () => {
    throw fail
  })
  const source = new Entity('slow', [], load)
  source.mount()
  const pending = History.events.at(-1)!
  await source.pendingPromise?.catch(() => {})
  const failed = History.events.at(-1)!
  source.unmount()
  const late = new Entity('constructor', [], () => 'live only')
  late.mount()
  const count = History.events.length
  function Panel() {
    const state = useEntityState(source)
    const value = useEntity(late)
    const missing = useEntityState(late)
    return (
      <output>
        {[
          state.status,
          String(state.error),
          String(value),
          String(missing.value)
        ].join('/')}
      </output>
    )
  }
  const app = (frame: HistoryEvent) => (
    <ReplayBoundary frame={frame} preview={<Panel />}>
      Current
    </ReplayBoundary>
  )
  const view = render(app(pending))
  expect(screen.getByText('pending/null/null/null')).toBeTruthy()
  view.rerender(app(failed))
  expect(screen.getByText('error/Error: offline/null/null')).toBeTruthy()
  expect(source.isMounted()).toBe(false)
  expect(late.getTotalMounts()).toBe(1)
  expect(load).toHaveBeenCalledTimes(1)
  expect(History.events).toHaveLength(count)
  late.unmount()
})

it('blocks preview clicks and programmatic mutations while allowing live writes', () => {
  const run = vi.fn(() => 'published')
  const send = new Mutation('send', [], run)
  History.push('incoming', [], () => {})
  const frame = History.events.at(-1)!
  let preview!: () => string
  function Action() {
    const publish = useMutation(send)
    preview = publish
    return (
      <button type="button" onClick={publish}>
        Send
      </button>
    )
  }
  const view = render(
    <ReplayBoundary frame={frame} preview={<Action />}>
      Live
    </ReplayBoundary>
  )
  expect(
    view.container.querySelector('[data-daags-replay]')?.hasAttribute('inert')
  ).toBe(true)
  fireEvent.click(screen.getByText('Send'))
  expect(() => preview()).toThrow('read-only replay')
  expect(run).not.toHaveBeenCalled()
  expect(History.events).toHaveLength(1)
  expect(send.getFn()()).toBe('published')
  expect(run).toHaveBeenCalledTimes(1)
})

it('contains a broken preview and recovers on the next frame', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  History.push('first', [], () => {})
  History.push('second', [], () => {})
  const [first, second] = History.events
  function Panel() {
    if (useReplayFrame() === first) {
      throw new Error('Incomplete frame')
    }
    return <span>Ready</span>
  }
  const app = (frame: HistoryEvent) => (
    <ReplayBoundary frame={frame} preview={<Panel />}>
      <input aria-label="draft" />
    </ReplayBoundary>
  )
  const view = render(app(first))
  const draft = screen.getByLabelText('draft')
  expect(screen.getByText(/This frame cannot be displayed/)).toBeTruthy()
  view.rerender(app(second))
  expect(screen.getByText('Ready')).toBeTruthy()
  expect(screen.getByLabelText('draft')).toBe(draft)
  error.mockRestore()
})

it('keeps the live tree for uncaptured events and isolates suspended preview content', () => {
  unsubscribe()
  History.push('before', [], () => {})
  unsubscribe = History.subscribe(() => {})
  History.push('after', [], () => {})
  const [before, after] = History.events
  const pending = new Promise<void>(() => {})
  function Loading(): never {
    throw pending
  }
  const demo = (frame: HistoryEvent | null) => (
    <ReplayBoundary frame={frame} preview={<Loading />}>
      <button>Live</button>
    </ReplayBoundary>
  )
  const view = render(demo(before))
  const live = screen.getByRole('button')
  expect(screen.queryByText('Loading preview…')).toBeNull()
  view.rerender(demo(after))
  expect(screen.getByText('Loading preview…')).toBeTruthy()
  view.rerender(demo(null))
  expect(screen.getByRole('button')).toBe(live)
})
