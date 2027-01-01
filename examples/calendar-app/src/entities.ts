import { Entity, Mutation } from '@daags/core'
import {
  ICalDate,
  ICalMonth,
  CalMonth,
  getCurrentMonth,
  parseDay,
  parseMonth
} from './dates'

export interface IEvent {
  id: string
  title: string
  date: Date
  startTime: Date
  endTime: Date
  description: string
  calendarId: string
}

export const getDefaultEvent = (day: ICalDate | null) => {
  const start = day
    ? new Date(day.year, day.month - 1, day.date, 9)
    : new Date()
  const end = new Date(start.getTime() + 3600000)
  return {
    id: '',
    title: '',
    description: '',
    date: start,
    startTime: start,
    endTime: end,
    calendarId: '-1'
  }
}

export interface ICalendar {
  id: string
  name: string
  color: string
  desc?: string
}

/* urlState */

const urlState = new Entity('urlState' as const, [], () => window.location.href)

// One navigation must produce one history entry and one graph update.
function syncLocation() {
  Entity.batch(() => {
    isEditingActiveEvent = false
    editingActiveEvent.handleParentChange()
    urlState.handleParentChange()
  })
}
window.addEventListener('popstate', syncLocation)

function navigate(url: URL) {
  if (url.href !== window.location.href) {
    history.pushState({}, '', url)
  }
  syncLocation()
}

function clearSelection(url: URL) {
  url.searchParams.delete('activeDate')
  url.searchParams.delete('activeEventId')
}

/* calendarId */

const getCalendarIdFromUrl = (url: string): string | null => {
  const parsedUrl = new URL(url)
  const pathParts = parsedUrl.pathname.split('/')
  if (pathParts[1] === 'calendar' && pathParts[2]) {
    return pathParts[2]
  } else {
    return null
  }
}

function navigateToCalendarId(currentUrl: string, id?: string) {
  const url = new URL(currentUrl)
  url.pathname = id ? `/calendar/${id}` : '/calendar'
  clearSelection(url)
  navigate(url)
}

const calendarId = new Entity('calendarId' as const, [urlState], ([location]) =>
  getCalendarIdFromUrl(location.getState()!)
)

export const setCalendarId = new Mutation(
  'setCalendarId' as const,
  [urlState],
  (deps, calendarId: string) =>
    navigateToCalendarId(deps.urlState.getState() || '', calendarId)
)

export const clearCalendarId = new Mutation(
  'clearCalendarId' as const,
  [urlState],
  (deps) => navigateToCalendarId(deps.urlState.getState() || '')
)

/* auth */

export const auth = new Entity('auth' as const, [], () => {
  return true
})

/* calendarAPI */

const calendarAPI = new Entity('calendarApi' as const, [], () => {})

/* calendars */

async function getCalendars(): Promise<ICalendar[]> {
  const response = await fetch('/api/calendars')
  if (!response.ok) {
    throw new Error('Failed to load calendars')
  }
  return response.json()
}

export const calendars = new Entity(
  'calendars' as const,
  [calendarAPI, auth],
  getCalendars
)

// In-flight writes are UI state. Only successful writes invalidate the event list.
type Requests = Record<string, { status: 'pending'; id?: string }>
const createRequests: Requests = {}
const deleteRequests: Requests = {}
const updateRequests: Requests = {}
let nextRequest = 0
let revision = 0
const eventRevision = new Entity('eventRevision', [], () => revision)

export const eventAPI = new Entity('eventAPI', [], () => ({
  createRequests: { ...createRequests },
  deleteRequests: { ...deleteRequests },
  updateRequests: { ...updateRequests }
}))

async function writeEvent(
  requests: Requests,
  url: string,
  options: RequestInit,
  id?: string
) {
  const token = ++nextRequest
  requests[token] = { status: 'pending', id }
  eventAPI.handleParentChange()
  try {
    const response = await fetch(url, options)
    if (!response.ok) {
      throw new Error('Write failed (' + response.status + ')')
    }
    revision++
    eventRevision.handleParentChange()
    return response
  } finally {
    delete requests[token]
    eventAPI.handleParentChange()
  }
}

export const createEventMutation = new Mutation(
  'createEvent',
  [eventAPI, eventRevision],
  async (_, event: IEvent) => {
    const response = await writeEvent(
      createRequests,
      `/api/calendar/${event.calendarId}/events`,
      { method: 'POST', body: JSON.stringify({ ...event, id: undefined }) }
    )
    const saved = await response.json()
    return { ...event, id: saved.id }
  }
)
export const updateEventMutation = new Mutation(
  'updateEvent',
  [eventAPI, eventRevision],
  (_, event: IEvent) =>
    writeEvent(
      updateRequests,
      `/api/calendar/${event.calendarId}/events`,
      { method: 'PUT', body: JSON.stringify(event) },
      event.id
    )
)
export const deleteEventMutation = new Mutation(
  'deleteEvent',
  [eventAPI, eventRevision],
  (_, calendarId: string, eventId: string) =>
    writeEvent(
      deleteRequests,
      `/api/calendar/${calendarId}/events/${eventId}`,
      { method: 'DELETE' },
      eventId
    )
)

/* activeCalendar */

export const activeCalendar = new Entity(
  'activeCalendar',
  [calendarId, calendars],
  () =>
    calendars
      .getState()
      ?.find((calendar) => calendar.id === calendarId.getState()) ?? null
)

/* activeMonth */

function monthFromUrl(url: URL) {
  const month = parseMonth(url.searchParams.get('activeMonth'))
  const day = parseDay(url.searchParams.get('activeDate'))
  return month ?? (day ? new CalMonth(day.year, day.month) : getCurrentMonth())
}

export const activeMonth = new Entity('activeMonth', [urlState], ([location]) =>
  monthFromUrl(new URL(location.getState()!))
)

export const setActiveMonth = new Mutation(
  'setActiveMonth',
  [urlState],
  (deps, month: ICalMonth | null) => {
    const url = new URL(deps.urlState.getState() || '')
    clearSelection(url)
    if (month) {
      url.searchParams.set('activeMonth', `${month.year}-${month.month}`)
    } else {
      url.searchParams.delete('activeMonth')
    }
    navigate(url)
  }
)

/* currentMonthEvents */

const getEvents = async (
  calendarId: string | null,
  activeMonth: ICalMonth | null
) => {
  if (!calendarId || !activeMonth) {
    return null
  }
  const response = await fetch(
    `/api/calendar/${calendarId}/events?activeMonth=${activeMonth.year}-${activeMonth.month}`
  )
  if (!response.ok) {
    throw new Error('Failed to load events')
  }
  type EventJson = Omit<IEvent, 'date' | 'startTime' | 'endTime'> & {
    date: string
    startTime: string
    endTime: string
  }
  const events: EventJson[] = await response.json()
  return events.map((event) => ({
    ...event,
    date: new Date(event.date),
    startTime: new Date(event.startTime),
    endTime: new Date(event.endTime)
  }))
}

export const currentMonthEvents = new Entity(
  'currentMonthEvents' as const,
  [calendarId, activeMonth, eventRevision, auth],
  (deps) => {
    return getEvents(deps[0].getState(), deps[1].getState())
  }
)

/* activeDate */

export const activeDate = new Entity(
  'activeDate',
  [urlState, activeMonth],
  ([location, month]) => {
    const day = parseDay(
      new URL(location.getState()!).searchParams.get('activeDate')
    )
    const current = month.getState()
    return day && day.year === current?.year && day.month === current.month
      ? day
      : null
  }
)

export const setActiveDate = new Mutation(
  'setActiveDate',
  [urlState],
  (deps, day: ICalDate | null) => {
    const url = new URL(deps.urlState.getState() || '')
    clearSelection(url)
    if (day) {
      url.searchParams.set('activeMonth', `${day.year}-${day.month}`)
      url.searchParams.set('activeDate', `${day.year}-${day.month}-${day.date}`)
    }
    navigate(url)
  }
)

/* activeDateEvents */

const getActiveDateEvents = (
  activeDate: ICalDate | null,
  events: IEvent[] | null
) => {
  if (events === null || activeDate === null) {
    return null
  }
  return events.filter((event: IEvent) => {
    return (
      event.date.getFullYear() === activeDate.year &&
      event.date.getMonth() + 1 === activeDate.month &&
      event.date.getDate() === activeDate.date
    )
  })
}

export const activeDateEvents = new Entity(
  'activeDateEvents' as const,
  [activeDate, currentMonthEvents],
  (deps) => {
    return getActiveDateEvents(deps[0].getState(), deps[1].getState())
  }
)

/* importantEvents */

export const importantEvents = new Entity(
  'importantEvents' as const,
  [calendarId, eventAPI],
  () => []
)

/* activeEventId */

const getActiveEventIdFromUrlParam = (url: string): string | null => {
  const params = new URLSearchParams(new URL(url).search)
  const activeEventIdString = params.get('activeEventId')
  if (!activeEventIdString) {
    return null
  }
  return activeEventIdString
}

const navigateToActiveEventId = (current: string, id: string | null) => {
  const url = new URL(current)
  if (id === null) {
    url.searchParams.delete('activeEventId')
  } else {
    url.searchParams.set('activeEventId', id)
  }
  navigate(url)
}

export const activeEventId = new Entity('activeEventId', [urlState], (deps) => {
  return getActiveEventIdFromUrlParam(deps[0].getState() || '')
})

export const setActiveEventId = new Mutation(
  'setActiveEventId' as const,
  [urlState],
  (deps, activeEventId: string | null) => {
    navigateToActiveEventId(deps.urlState.getState() || '', activeEventId)
  }
)

/* activeEvent */

const getActiveEvent = (
  activeEventId: string | null,
  events: IEvent[] | null
) => {
  if (!events) {
    return null
  }
  return (
    events.find((event: IEvent) => {
      return event.id === activeEventId
    }) || null
  )
}

export const activeEvent = new Entity(
  'activeEvent',
  [activeEventId, currentMonthEvents],
  (deps) => {
    return getActiveEvent(deps[0].getState(), deps[1].getState())
  }
)

/* editingActiveEvent */

let isEditingActiveEvent = false

export const editingActiveEvent = new Entity(
  'editingActiveEvent' as const,
  [],
  () => isEditingActiveEvent
)

export const setEditingActiveEvent = new Mutation(
  'setEditingActiveEvent' as const,
  [editingActiveEvent],
  (deps, val: boolean) => {
    isEditingActiveEvent = val
    deps.editingActiveEvent.handleParentChange()
  }
)
