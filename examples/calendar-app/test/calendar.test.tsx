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
import App from '../src/components/App'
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
  const event = { ...getDefaultEvent(null), id: '2', calendarId: '1' }
  request.mockRejectedValueOnce(new Error('offline'))
  try {
    await expect(updateEventMutation.getFn()(event)).rejects.toThrow('offline')
    expect(request).toHaveBeenCalledWith(
      '/api/calendar/1/events',
      expect.objectContaining({ method: 'PUT' })
    )
    expect(eventAPI.getState()?.updateRequests).toEqual({})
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
