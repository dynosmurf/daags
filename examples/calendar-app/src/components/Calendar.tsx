import {
  activeCalendar,
  currentMonthEvents,
  activeMonth,
  activeDate,
  setActiveMonth,
  setActiveDate,
  clearCalendarId
} from '../entities'
import {
  monthNames,
  dayNames,
  getDaysInMonth,
  datesMatch,
  getCurrentMonth
} from '../dates'
import { useEntity, useEntityState, useMutation } from '@daags/hooks'
import { memo } from 'react'
import { format } from 'date-fns'

export const Calendar = memo(() => {
  const activeMonthVal = useEntity(activeMonth) || getCurrentMonth()
  const setActiveMonthFn = useMutation(setActiveMonth)
  const activeDateVal = useEntity(activeDate)
  const setActiveDateFn = useMutation(setActiveDate)
  const clearActiveCalendar = useMutation(clearCalendarId)

  const activeCalendarVal = useEntity(activeCalendar)
  const events = useEntityState(currentMonthEvents)

  if (activeCalendarVal === null) {
    return <>No matching calendar found.</>
  }
  const eventList = events.status === 'idle' ? events.value ?? [] : []
  const daysInMonth = getDaysInMonth(activeMonthVal)

  return (
    <div className="flex flex-col">
      <div className="py-2 px-4">
        <div className="flex">
          <h1 className="text-3xl">
            <button
              title="Choose a calendar"
              onClick={() => clearActiveCalendar()}
            >
              {activeCalendarVal.name}
            </button>
          </h1>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl text-left w-full">
              {monthNames[activeMonthVal.month - 1]} {activeMonthVal.year}
            </h2>
          </div>
          <div className="flex content-center justify-end">
            <div className="self-center">
              <button
                className="rounded-md bg-indigo-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                onClick={() => {
                  setActiveMonthFn(activeMonthVal.getPrev())
                }}
              >
                Previous
              </button>
            </div>
            <div className="pl-2">
              <button
                className="rounded-md bg-indigo-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                onClick={() => {
                  setActiveMonthFn(activeMonthVal.getNext())
                }}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      </div>

      {events.status === 'pending' && (
        <p role="status" className="px-4 py-2">
          Loading events…
        </p>
      )}
      {events.status === 'error' && (
        <p role="alert" className="px-4 py-2">
          Could not load events.{' '}
          <button
            className="underline"
            onClick={() => currentMonthEvents.refresh()}
          >
            Retry
          </button>
        </p>
      )}
      <div className="px-2 sm:px-4">
        <div className="w-full rounded-lg border border-gray-200 overflow-hidden bg-gray-200">
          <div className="grid grid-cols-7 w-full gap-[1px]">
            {dayNames.map((day) => {
              return (
                <div key={day} className="py-1 text-center bg-white">
                  {day}
                </div>
              )
            })}
            {daysInMonth.map((week) => {
              return week.map((day, j) => {
                const isActive = activeDateVal && datesMatch(day, activeDateVal)
                const isPadding = day.month !== activeMonthVal?.month
                let bgColor = 'bg-white'
                bgColor = isPadding ? 'bg-[#f8f8f8]' : bgColor
                const textColor = isPadding ? 'text-gray-400' : ''

                const currentDayEvents = eventList.filter(
                  (event) =>
                    event.date.getFullYear() === day.year &&
                    event.date.getMonth() + 1 === day.month &&
                    event.date.getDate() === day.date
                )
                const displayEvents = currentDayEvents.slice(0, 4)
                const moreCount = currentDayEvents.length - displayEvents.length
                return (
                  <button
                    key={j}
                    onClick={() => setActiveDateFn(day)}
                    className="min-w-0 text-left"
                    type="button"
                    aria-label={`${monthNames[day.month - 1]} ${day.date}, ${
                      day.year
                    }`}
                  >
                    <div
                      className={`px-1 py-2 h-32 overflow-hidden cursor-pointer hover:bg-blue-500 hover:text-white transition  ${bgColor} ${textColor}`}
                    >
                      <div className="pb-1.5">
                        <div
                          className={
                            isActive
                              ? 'aspect-square flex justify-center items-center w-7 bg-indigo-600 text-white rounded-full text-small'
                              : 'font-thin w-7 aspect-square'
                          }
                        >
                          {day.date}
                        </div>
                      </div>
                      <div className="text-xs [container-type:inline-size]">
                        {displayEvents.map((event) => {
                          return (
                            <div
                              className="flex"
                              key={event.id}
                              title={event.title}
                            >
                              <div className="truncate flex-grow">
                                {event.title}
                              </div>{' '}
                              <div className="hidden [@container(min-width:100px)]:block font-thin">
                                {format(event.startTime, 'h:mma')}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                      {moreCount > 0 && (
                        <div className="text-xs text-center">
                          ... {moreCount} more
                        </div>
                      )}
                    </div>
                  </button>
                )
              })
            })}
          </div>
        </div>
      </div>
    </div>
  )
})
