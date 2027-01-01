import { useEffect, useRef } from 'react'
import { Calendar } from './Calendar'
import { DayView } from './DayView'
import { EventEdit } from './EventEdit'
import { EventView } from './EventView'
import {
  activeDate,
  editingActiveEvent,
  calendars,
  activeCalendar,
  setCalendarId,
  activeEvent
} from '../entities'
import { useEntity, useEntityState, useMutation } from '@daags/hooks'
import { Spinner } from './ui/Spinner'

function App() {
  const activeDateVal = useEntity(activeDate)
  const selected = useEntityState(activeEvent)
  const activeEventVal = selected.status === 'idle' ? selected.value : null
  const editingActiveEventVal = useEntity(editingActiveEvent)
  const { value: calendarsVal, status } = useEntityState(calendars)
  const activeCalendarVal = useEntity(activeCalendar)
  const setActiveCalendar = useMutation(setCalendarId)

  const pane = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (pane.current) {
      pane.current.scrollTop = 0
      if (window.innerWidth < 1024) {
        pane.current.scrollIntoView({ block: 'start' })
      }
    }
  }, [activeDateVal, activeEventVal, editingActiveEventVal])

  if (status === 'error') {
    return (
      <div role="alert" className="p-4">
        Could not load calendars.{' '}
        <button className="underline" onClick={() => calendars.refresh()}>
          Retry
        </button>
      </div>
    )
  }

  const isLoaded = calendarsVal !== null

  const isAsideActive = activeEventVal || activeDateVal !== null

  return (
    <div
      ref={pane}
      className="relative bg-white lg:h-screen lg:overflow-y-auto"
    >
      {!isLoaded && <Spinner />}
      {isLoaded && !activeCalendarVal && (
        <div className="flex items-center justify-center min-h-screen">
          <div className="w-full max-w-sm px-4">
            <h3 className="py-2 px-4 text-lg font-bold">Calendars</h3>
            <div className="rounded-md border shadow-sm bg-gray-200 grid gap-[1px] overflow-hidden">
              {calendarsVal.map((cal) => {
                return (
                  <button
                    type="button"
                    key={cal.id}
                    className="text-left px-4 py-2 bg-white cursor-pointer hover:bg-blue-500 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                    onClick={() => {
                      setActiveCalendar(cal.id)
                    }}
                  >
                    {cal.name}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {isLoaded && activeCalendarVal && (
        <div className="flex flex-wrap-reverse items-end">
          <div className="relative min-w-0 flex-[2_0_min(100%,480px)]">
            <Calendar />
          </div>

          <aside
            className={
              isAsideActive ? 'flex-[1_0_min(100%,300px)] min-w-0' : 'hidden'
            }
          >
            {activeDateVal && !activeEventVal && !editingActiveEventVal && (
              <DayView key={JSON.stringify(activeDateVal)} />
            )}

            {!editingActiveEventVal && activeEventVal && <EventView />}

            {editingActiveEventVal && <EventEdit />}
          </aside>
        </div>
      )}
    </div>
  )
}

export default App
