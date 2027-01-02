import { History, type HistoryEvent } from '@daags/core'
import type { Cart } from './presentation'

export type Timeline = {
  events: HistoryEvent[]
  index: number
  live: boolean
  playing: boolean
}

// The compact timeline plays only the frames visible when playback begins.
// New pushes continue to arrive, but they do not extend that interval.
export function record(
  view: Cart['view'],
  paint: (timeline: Timeline) => void
) {
  let end: number | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false

  const frames = () =>
    History.events.filter(
      (e) => e.hasSnapshot && e.type !== 'mount' && e.type !== 'unmount'
    )

  function pause() {
    end = undefined
    clearTimeout(timer)
    timer = undefined
  }

  function seek(event?: HistoryEvent) {
    pause()
    view.select(event && History.events.includes(event) ? event : null)
    update()
  }

  function releaseExpired() {
    if (view.frame && !History.events.includes(view.frame)) {
      pause()
      view.select(null)
    }
  }

  function update() {
    if (disposed) {
      return
    }
    releaseExpired()
    const events = frames()
    const index = view.frame ? events.indexOf(view.frame) : events.length - 1
    const next = events[index + 1]
    if (end !== undefined) {
      if (!next || next.id > end) {
        pause()
      } else if (!timer) {
        timer = setTimeout(() => {
          timer = undefined
          if (!History.events.includes(next)) {
            seek()
            return
          }
          view.select(next)
          update()
        }, 760)
      }
    }
    paint({ events, index, live: !view.frame, playing: end !== undefined })
  }

  function toggle() {
    if (end !== undefined) {
      pause()
    } else {
      const events = frames()
      if (events.length < 2) {
        return
      }
      end = events[events.length - 1].id
      if (!view.frame || view.frame.id === end) {
        const start = events.findLastIndex(
          (e) => e.type === 'mutation' || e.origin === 'push'
        )
        view.select(events[start >= 0 && start < events.length - 1 ? start : 0])
      }
    }
    update()
  }

  // Keep every recorded event but paint the strip once per synchronous burst.
  // Expiring a cursor must release the read-only view immediately.
  let scheduled = false
  const stop = History.subscribe(() => {
    releaseExpired()
    if (!scheduled) {
      scheduled = true
      queueMicrotask(() => {
        scheduled = false
        update()
      })
    }
  })
  return {
    seek,
    toggle,
    dispose() {
      if (!disposed) {
        disposed = true
        pause()
        stop()
        view.select(null)
      }
    }
  }
}

export function label(event: HistoryEvent) {
  let key: string
  if (event.type === 'mutation') {
    key = event.mutation.key
  } else {
    key = event.type === 'operation' ? event.operation.key : event.entity.key
  }
  const cause = event.origin
  const status =
    event.type === 'get' && !event.request
      ? 'Pending'
      : cause[0].toUpperCase() + cause.slice(1)
  return { key, status, cause }
}
