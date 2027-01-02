// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import type { Window } from 'happy-dom'
import { History, type HistoryEvent } from '@daags/core'
import { ReplayBoundary } from '@daags/hooks'
import App from '../src/components/App'
import { seedEvents } from '../src/api'
import { CalMonth, getDaysInMonth, parseDay, parseMonth } from '../src/dates'
import {
  currentMonthEvents,
  getDefaultEvent,
  updateEventMutation,
  eventAPI
} from '../src/entities'

const dom = (window as unknown as Window).happyDOM
const url =
  'http://localhost/calendar/1?activeMonth=2026-4&activeDate=2026-4-18'
const reply = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status })
const request = vi.fn(async (path: string, options?: RequestInit) => {
  if (path === '/api/calendars') {
    return reply([{ id: '1', name: 'Personal' }])
  }
  return options?.method === 'POST' ? reply({ id: '6' }, 201) : reply([])
})

beforeEach(() => {
  dom.setURL(url)
  window.dispatchEvent(new Event('popstate'))
  // This version of happy-dom does not implement history traversal.
  vi.spyOn(history, 'pushState').mockImplementation((_, __, location) =>
    dom.setURL(String(location))
  )
  vi.stubGlobal('fetch', request)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  request.mockClear()
})

it('uses local dates, rejects malformed links and starts a Sunday month on the first', () => {
  expect(parseDay('2026-2-29')).toBeNull()
  expect(parseDay('2024-2-29')?.date).toBe(29)
  expect(parseMonth('2026-13')).toBeNull()
  expect(parseMonth('garbage')).toBeNull()
  const weeks = getDaysInMonth(new CalMonth(2026, 2))
  expect(weeks).toHaveLength(4)
  expect(weeks[0][0].date).toBe(1)
})

it('updates month and selection together and responds to popstate', async () => {
  render(<App />)
  await screen.findByText('April 18th, 2026')
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(history.pushState).toHaveBeenCalledTimes(1)
  expect(window.location.search).toBe('?activeMonth=2026-5')
  expect(screen.queryByText('April 18th, 2026')).toBeNull()
  await act(async () => {
    dom.setURL(url)
    window.dispatchEvent(new Event('popstate'))
  })
  expect(screen.getByText('April 18th, 2026')).toBeTruthy()
})

it('keeps a failed draft open and refreshes only once after a successful retry', async () => {
  render(<App />)
  fireEvent.click(await screen.findByText('Add Event'))
  const title = screen.getByPlaceholderText('Title')
  fireEvent.change(title, { target: { value: 'Workshop' } })
  request.mockClear()
  request.mockResolvedValueOnce(reply({}, 503))
  fireEvent.click(screen.getByText('Save'))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.getByDisplayValue('Workshop')).toBe(title)
  expect(request).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('Save'))
  await screen.findByText('Add Event')
  const [, options] = request.mock.calls[1]
  const payload = JSON.parse(String(options?.body))
  expect(options?.method).toBe('POST')
  expect(payload).not.toHaveProperty('id')
  expect(new Date(payload.date).getDate()).toBe(18)
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    '/api/calendar/1/events',
    '/api/calendar/1/events',
    '/api/calendar/1/events?activeMonth=2026-4'
  ])
})

it('uses the event calendar in the PUT path and clears state on network failure', async () => {
  eventAPI.mount()
  History.clear()
  const event = { ...getDefaultEvent(null), id: '2', calendarId: '1' }
  request.mockRejectedValueOnce(new Error('offline'))
  try {
    await expect(updateEventMutation.getFn()(event)).rejects.toThrow('offline')
    expect(request).toHaveBeenCalledWith(
      '/api/calendar/1/events',
      expect.objectContaining({ method: 'PUT' })
    )
    expect(eventAPI.getState()?.updateRequests).toEqual({})
    expect(History.events.map((event) => event.origin)).toEqual([
      'mutation',
      'request',
      'direct',
      'error',
      'direct'
    ])
    const [, started, , failed] = History.events
    expect(started).toMatchObject({
      operation: { key: 'PUT events', targets: ['eventAPI'] },
      request: { id: expect.any(Number) }
    })
    expect(failed.request).toBe(started.request)
    expect(failed.durationMs).toBeGreaterThanOrEqual(0)
    expect(
      History.events.every((event) => event.cause === History.events[0].cause)
    ).toBe(true)
  } finally {
    eventAPI.unmount()
  }
})

it('retries failed reads and avoids showing a day in the adjacent month', async () => {
  const app = render(<App />)
  await screen.findByText('April 2026')
  request.mockResolvedValueOnce(reply({}, 503))
  await act(async () => {
    currentMonthEvents.refresh()
    await currentMonthEvents.pendingPromise?.catch(() => {})
  })
  const event = {
    ...getDefaultEvent({ year: 2026, month: 4, date: 1 }),
    id: '1',
    calendarId: '1',
    title: 'Meeting'
  }
  request.mockResolvedValueOnce(reply([event]))
  fireEvent.click(screen.getByText('Retry'))
  await screen.findByText('Meeting')
  expect(within(app.container).getAllByText('Meeting')).toHaveLength(1)
})

function delayedResponse() {
  let resolve!: (value: Response) => void
  const promise = new Promise<Response>((done) => {
    resolve = done
  })
  request.mockReturnValueOnce(promise)
  return async (value: unknown) => {
    await act(async () => resolve(reply(value)))
  }
}

it('cancels superseded month reads and ignores responses from a transport that kept running', async () => {
  const { unmount } = render(<App />)
  await screen.findByText('April 2026')
  const may = delayedResponse()
  const next = screen.getByRole('button', { name: 'Next' })
  fireEvent.click(next)
  const maySignal = request.mock.calls.at(-1)?.[1]?.signal
  expect(maySignal?.aborted).toBe(false)
  const june = delayedResponse()
  fireEvent.click(next)
  expect(maySignal?.aborted).toBe(true)
  const juneSignal = request.mock.calls.at(-1)?.[1]?.signal
  expect(juneSignal?.aborted).toBe(false)
  await may([])
  expect(currentMonthEvents.getSnapshot()).toMatchObject({
    status: 'pending',
    value: null
  })
  unmount()
  expect(juneSignal?.aborted).toBe(true)
  await june([])
  expect(currentMonthEvents.getState()).toBeNull()
})

it.each(['before', 'after'])(
  'creates on the selected day when saving %s the new month loads',
  async (timing) => {
    const old = {
      ...getDefaultEvent({ year: 2026, month: 4, date: 18 }),
      title: 'April meeting',
      id: '1',
      calendarId: '1'
    }
    dom.setURL(url + '&activeEventId=1')
    render(<App />)
    await screen.findByText('April 2026')
    request.mockResolvedValueOnce(reply([old]))
    await act(async () => {
      currentMonthEvents.refresh()
      await currentMonthEvents.pendingPromise
    })
    await screen.findByText('Edit Event')
    const finish = delayedResponse()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'May 10, 2026' }))
    fireEvent.click(screen.getByText('Add Event'))
    const title = screen.getByPlaceholderText('Title')
    expect(title).toHaveProperty('value', '')
    fireEvent.change(title, { target: { value: 'May meeting' } })
    if (timing === 'after') {
      await finish([])
    }
    expect(screen.getByText('Create Event')).toBeTruthy()
    fireEvent.click(screen.getByText('Save'))
    if (timing === 'before') {
      await finish([])
    }
    await screen.findByText('Add Event')
    const writes = request.mock.calls.filter(([, options]) => options?.method)
    expect(writes).toHaveLength(1)
    const [path, options] = writes[0]
    expect(path).toBe('/api/calendar/1/events')
    expect(options?.method).toBe('POST')
    const draft = JSON.parse(String(options?.body))
    expect(draft).not.toHaveProperty('id')
    expect(draft.title).toBe('May meeting')
    expect(new Date(draft.date)).toEqual(new Date(2026, 4, 10, 9))
  }
)

it('keeps a newer draft open when the previous save finishes', async () => {
  render(<App />)
  fireEvent.click(await screen.findByText('Add Event'))
  fireEvent.change(screen.getByPlaceholderText('Title'), {
    target: { value: 'First' }
  })
  const finish = delayedResponse()
  fireEvent.click(screen.getByText('Save'))
  expect(screen.getByText('Save')).toHaveProperty('disabled', true)
  fireEvent.click(screen.getByRole('button', { name: 'April 19, 2026' }))
  fireEvent.click(screen.getByText('Add Event'))
  fireEvent.change(screen.getByPlaceholderText('Title'), {
    target: { value: 'Second' }
  })
  await finish({ id: '6' })
  expect(screen.getByDisplayValue('Second')).toBeTruthy()
  expect(screen.getByText('Save')).toHaveProperty('disabled', false)
})

it('accepts a committed POST without reading its unused body', async () => {
  render(<App />)
  fireEvent.click(await screen.findByText('Add Event'))
  fireEvent.change(screen.getByPlaceholderText('Title'), {
    target: { value: 'Single' }
  })
  request.mockResolvedValueOnce(new Response(null, { status: 201 }))
  fireEvent.click(screen.getByText('Save'))
  await screen.findByText('Add Event')
  expect(
    request.mock.calls.filter(([, o]) => o?.method === 'POST')
  ).toHaveLength(1)
  expect(screen.queryByRole('alert')).toBeNull()
})

it('preserves the month inferred from a date-only link on close', async () => {
  dom.setURL('http://localhost/calendar/1?activeDate=2025-7-4')
  render(<App />)
  await screen.findByText('July 4th, 2025')
  fireEvent.click(screen.getByText('Close modal'))
  expect(window.location.search).toBe('?activeMonth=2025-7')
  expect(screen.getByText('July 2025')).toBeTruthy()
})

it.each([
  [3, 14],
  [11, 7]
])(
  'keeps one-hour events outside ambiguous times on 2027-%i-%i',
  (month, date) => {
    vi.stubEnv('TZ', 'America/Los_Angeles')
    try {
      for (const event of seedEvents(new Date(2027, month - 1, date, 12))) {
        expect(event.endTime.getHours() - event.startTime.getHours()).toBe(1)
        expect(event.startTime.getTimezoneOffset()).toBe(
          event.endTime.getTimezoneOffset()
        )
        expect(event.endTime.getTime() - event.startTime.getTime()).toBe(
          3600000
        )
      }
    } finally {
      vi.unstubAllEnvs()
    }
  }
)

it('retains the original times when a time field is cleared', async () => {
  render(<App />)
  fireEvent.click(await screen.findByText('Add Event'))
  for (const label of ['Start Time', 'End Time']) {
    const input = screen.getByLabelText<HTMLInputElement>(label)
    const time = input.value
    fireEvent.change(input, { target: { value: '' } })
    expect(input.value).toBe(time)
  }
})

it.each(['PUT', 'DELETE'])(
  'prevents editing a stale event while its %s is still pending',
  async (method) => {
    const meeting = {
      ...getDefaultEvent({ year: 2026, month: 4, date: 18 }),
      title: 'Meeting',
      id: '1',
      calendarId: '1'
    }
    render(<App />)
    await screen.findByText('April 2026')
    request.mockResolvedValueOnce(reply([meeting]))
    await act(async () => {
      currentMonthEvents.refresh()
      await currentMonthEvents.pendingPromise
    })
    const pane = within(screen.getByRole('complementary'))
    const finish = delayedResponse()
    if (method === 'PUT') {
      fireEvent.click(pane.getByText('Meeting'))
      fireEvent.click(pane.getByText('Edit Event'))
      fireEvent.change(pane.getByPlaceholderText('Title'), {
        target: { value: 'Renamed' }
      })
      fireEvent.click(pane.getByText('Save'))
      fireEvent.click(pane.getByText('Close modal'))
    } else {
      fireEvent.click(pane.getByRole('button', { name: 'Delete Meeting' }))
      await act(async () => {
        dom.setURL(url + '&activeEventId=1')
        window.dispatchEvent(new Event('popstate'))
      })
    }
    const edit = pane.getByText('Edit Event')
    const blocked = (edit as HTMLButtonElement).disabled
    fireEvent.click(edit)
    request.mockResolvedValueOnce(
      reply(method === 'PUT' ? [{ ...meeting, title: 'Renamed' }] : [])
    )
    await finish(true)
    expect(blocked).toBe(true)
    expect(pane.queryByPlaceholderText('Title')).toBeNull()
    if (method === 'PUT') {
      fireEvent.click(await pane.findByText('Edit Event'))
      expect(pane.getByDisplayValue('Renamed')).toBeTruthy()
    } else {
      expect(await pane.findByText('No events')).toBeTruthy()
    }
  }
)

it('previews past months and pending requests without navigating or replacing a draft', async () => {
  const stop = History.subscribe(() => {})
  const demo = (frame: HistoryEvent | null) => (
    <ReplayBoundary frame={frame}>
      <App />
    </ReplayBoundary>
  )
  try {
    const view = render(demo(null))
    await screen.findByText('Add Event')
    const april = History.events.at(-1)!
    History.clear()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText('May 2026')
    await act(async () => {})
    const loading = History.events.find(
      (event) =>
        event.type === 'get' && event.entity.key === 'currentMonthEvents'
    )!
    fireEvent.click(screen.getByRole('button', { name: 'May 10, 2026' }))
    fireEvent.click(await screen.findByText('Add Event'))
    const title = screen.getByPlaceholderText('Title')
    fireEvent.change(title, { target: { value: 'Unsent draft' } })
    const editor = History.events.at(-1)!
    const address = window.location.href
    const count = History.events.length
    request.mockClear()
    view.rerender(demo(april))
    const preview = within(
      document.querySelector<HTMLElement>('[data-daags-replay]')!
    )
    expect(preview.getByText('April 2026')).toBeTruthy()
    fireEvent.click(preview.getByText('Next'))
    view.rerender(demo(loading))
    expect(preview.getByText('Loading events…')).toBeTruthy()
    view.rerender(demo(editor))
    expect(preview.getByPlaceholderText<HTMLInputElement>('Title').value).toBe(
      ''
    )
    expect(document.querySelectorAll('#start-time')).toHaveLength(1)
    view.rerender(demo(null))
    expect(screen.getByDisplayValue('Unsent draft')).toBe(title)
    expect(window.location.href).toBe(address)
    expect(request).not.toHaveBeenCalled()
    expect(History.events).toHaveLength(count)
  } finally {
    stop()
  }
})
