import { createServer, Response } from 'miragejs'
import type { IEvent } from './entities'

const calendarNames = ['Work', 'Personal', 'Family', 'Friends']
const calendarColors = ['#E4572E', '#17BEBB', '#FFC914', '#76B041']
const calendars = calendarNames.map((name, id) => ({
  id: `${id}`,
  name,
  color: calendarColors[id]
}))

const eventTitles = [
  'Date Night',
  'Football Game',
  'Design Review',
  'Sales meeting',
  'Movie Night'
]
// Seed the visible local day, even on a UTC month boundary.
const today = new Date()
today.setHours(0, 0, 0, 0)
const events = eventTitles.map((title, i) => ({
  title,
  date: today,
  startTime: new Date(new Date(today).setHours(i)),
  endTime: new Date(new Date(today).setHours(i + 1)),
  description: `This is event ${i}`,
  calendarId: '1'
}))

function parseEvent(body: string): IEvent {
  const event = JSON.parse(body)
  return {
    ...event,
    date: new Date(event.date),
    startTime: new Date(event.startTime),
    endTime: new Date(event.endTime)
  }
}

export default function () {
  return createServer({
    seeds(server) {
      server.db.loadData({
        calendars,
        events
      })
    },
    routes() {
      this.get(
        '/api/calendars',
        (schema) => {
          return schema.db.calendars
        },
        { timing: 3000 }
      )
      this.get(
        '/api/calendar/:calendarId/events',
        (schema, request) => {
          const calendarId = request.params.calendarId
          if (!schema.db.calendars.find(calendarId)) {
            return new Response(404)
          }
          if (
            request.queryParams.activeMonth &&
            !Array.isArray(request.queryParams.activeMonth)
          ) {
            const [activeYear, activeMonth] =
              request.queryParams.activeMonth.split('-')
            const allEvents = schema.db.events
            return allEvents.filter((event) => {
              return (
                event.calendarId === calendarId &&
                '' + event.date.getFullYear() === activeYear &&
                '' + (event.date.getMonth() + 1) === activeMonth
              )
            })
          }
          return []
        },
        { timing: 2000 }
      )
      this.post('/api/calendar/:calendarId/events', function (schema, request) {
        const event = parseEvent(request.requestBody)
        if (
          event.calendarId !== request.params.calendarId ||
          !schema.db.calendars.find(event.calendarId)
        ) {
          return new Response(404)
        }
        return schema.db.events.insert({ ...event, id: undefined })
      })
      this.put('/api/calendar/:calendarId/events', function (schema, request) {
        const event = parseEvent(request.requestBody)
        if (
          event.calendarId !== request.params.calendarId ||
          schema.db.events.find(event.id)?.calendarId !== event.calendarId
        ) {
          return new Response(404)
        }
        schema.db.events.update(event.id, event)
        return true
      })
      this.delete(
        '/api/calendar/:calendarId/events/:eventId',
        function (schema, request) {
          const { eventId, calendarId } = request.params
          if (schema.db.events.find(eventId)?.calendarId !== calendarId) {
            return new Response(404)
          }
          schema.db.events.remove(eventId)
          return true
        }
      )
    }
  })
}
