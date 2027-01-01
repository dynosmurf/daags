import { useState, useCallback } from 'react'
import { getTime, setTime } from '../dates'
import {
  IEvent,
  activeEvent,
  activeDate,
  setEditingActiveEvent,
  createEventMutation,
  updateEventMutation,
  getDefaultEvent,
  eventAPI,
  activeCalendar
} from '../entities'
import { useEntity, useMutation } from '@daags/hooks'
import { Spinner } from './ui/Spinner'

export function EventEdit() {
  const event = useEntity(activeEvent)
  const day = useEntity(activeDate)
  const isNew = event === null
  const setEditingActiveEventFn = useMutation(setEditingActiveEvent)
  const activeCalendarVal = useEntity(activeCalendar)
  const createEvent = useMutation(createEventMutation)
  const updateEvent = useMutation(updateEventMutation)
  const eventAPIVal = useEntity(eventAPI)

  const isRequestPending =
    Object.values(eventAPIVal?.updateRequests ?? {}).some(
      (request) => request.id === event?.id
    ) || Object.keys(eventAPIVal?.createRequests ?? {}).length > 0

  const handleUnfocus = useCallback(() => {
    setEditingActiveEventFn(false)
  }, [setEditingActiveEventFn])

  const [localEvent, setLocalEvent] = useState<IEvent>(
    event ?? getDefaultEvent(day)
  )

  const [error, setError] = useState<string | null>(null)
  const handleSave = async () => {
    if (isRequestPending || !activeCalendarVal) {
      return
    }
    if (
      !localEvent.title.trim() ||
      localEvent.endTime <= localEvent.startTime
    ) {
      setError('Enter a title and an end time after the start time.')
      return
    }
    setError(null)
    try {
      if (isNew) {
        await createEvent({ ...localEvent, calendarId: activeCalendarVal.id })
      } else {
        await updateEvent(localEvent)
      }
      setEditingActiveEventFn(false)
    } catch {
      setError('Could not save the event. Please try again.')
    }
  }

  return (
    <>
      <div className="flex items-start justify-between p-4 border-b rounded-t dark:border-gray-600">
        {isNew && (
          <h3 className="text-xl font-semibold text-gray-900 dark:text-white">
            Create Event
          </h3>
        )}
        {!isNew && (
          <h3 className="text-xl font-semibold text-gray-900 dark:text-white">
            Edit Event
          </h3>
        )}
        <button
          type="button"
          className="text-gray-400 bg-transparent hover:bg-gray-200 hover:text-gray-900 rounded-lg text-sm w-8 h-8 ml-auto inline-flex justify-center items-center dark:hover:bg-gray-600 dark:hover:text-white"
          data-modal-hide="default-modal"
          onClick={handleUnfocus}
        >
          <svg
            className="w-3 h-3"
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 14 14"
          >
            <path
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="2"
              d="m1 1 6 6m0 0 6 6M7 7l6-6M7 7l-6 6"
            />
          </svg>
          <span className="sr-only">Close modal</span>
        </button>
      </div>
      <div>
        <div className="flex flex-col justify-between p-4">
          <div className="pb-2">
            <label className="font-thin text-sm">Title</label>
            <input
              type="text"
              className="border rounded-sm w-full p-2"
              placeholder="Title"
              value={localEvent.title}
              onChange={(e) =>
                setLocalEvent({ ...localEvent, title: e.target.value })
              }
            />
          </div>

          <div className="py-2">
            <label htmlFor="start-time" className="font-thin text-sm">
              Start Time
            </label>
            <div>
              <input
                id="start-time"
                type="time"
                value={getTime(localEvent.startTime)}
                onChange={(e) =>
                  setLocalEvent({
                    ...localEvent,
                    startTime: setTime(localEvent.date, e.target.value)
                  })
                }
              />
            </div>
          </div>
          <div className="py-2">
            <label htmlFor="end-time" className="font-thin text-sm">
              End Time
            </label>
            <div>
              <input
                id="end-time"
                type="time"
                value={getTime(localEvent.endTime)}
                onChange={(e) =>
                  setLocalEvent({
                    ...localEvent,
                    endTime: setTime(localEvent.date, e.target.value)
                  })
                }
              />
            </div>
          </div>
          <div className="py-2">
            <label className="font-thin text-sm">Notes</label>
            <textarea
              placeholder="Description"
              className="border rounded-sm w-full p-2"
              value={localEvent.description}
              onChange={(e) =>
                setLocalEvent({ ...localEvent, description: e.target.value })
              }
            />
          </div>
        </div>
        <div className="flex justify-end p-4 border-t rounded-b dark:border-gray-600">
          {error && <p role="alert">{error}</p>}
          <button
            disabled={isRequestPending}
            className="rounded-md bg-indigo-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            onClick={handleSave}
          >
            Save
            {isRequestPending && <Spinner />}
          </button>
        </div>
      </div>
    </>
  )
}
