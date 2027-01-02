import { History, type HistoryEvent } from '@daags/core'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'

export function eventKey(event: HistoryEvent) {
  if (event.type === 'mutation') {
    return event.mutation.key
  }
  return event.type === 'operation' ? event.operation.key : event.entity.key
}

export function eventTargets(event: HistoryEvent) {
  if (event.type === 'mutation') {
    return event.mutation.deps
  }
  return event.type === 'operation'
    ? event.operation.targets
    : [event.entity.key]
}

export function eventType(event: HistoryEvent) {
  if (event.type === 'operation' || event.type === 'mutation') {
    return event.origin
  }
  if (event.type === 'get' && !event.request) {
    return 'waiting'
  }
  return (event.async ? 'async ' : '') + event.type
}

export function eventName(event: HistoryEvent) {
  return eventType(event) + ' ' + eventKey(event)
}

export function requestLabel(event: HistoryEvent) {
  const duration = event.durationMs
  return event.request
    ? '#' +
        event.request.id +
        (duration === undefined ? '' : ' · ' + duration + ' ms')
    : ''
}

export function CauseLabel({ event }: { event: HistoryEvent }) {
  return (
    <span className="dv-cause" data-kind={event.origin}>
      {event.origin[0].toUpperCase() + event.origin.slice(1)}
    </span>
  )
}

export function usePlayback() {
  useSyncExternalStore(
    History.subscribe,
    History.getRevision,
    History.getRevision
  )
  const events = History.events.filter((event) => event.hasSnapshot)
  // Both ends are IDs. Inserting events or evicting old frames must not move
  // the cursor, restart the clock or extend playback indefinitely.
  const [cursor, setCursor] = useState<{ id: number; end?: number } | null>(
    null
  )
  const [speed, setSpeed] = useState(1)
  const [realTime, setRealTime] = useState(false)
  const clock = useRef<{ elapsed: number; since?: number }>({ elapsed: 0 })
  const selected = events.findIndex((event) => event.id === cursor?.id)
  const live = selected < 0
  const index = live ? events.length - 1 : selected
  const frame = index >= 0 ? events[index] : undefined
  const next = events[index + 1]?.id
  const gap =
    frame && next
      ? Math.max(0, events[index + 1].timestamp - frame.timestamp)
      : 0
  const interval = realTime ? gap : 1000
  const playing = !live && cursor?.end !== undefined && next <= cursor.end

  useEffect(() => {
    if (!playing || !cursor) {
      return
    }
    const end = cursor.end
    const segment = clock.current
    const start = segment.since ?? performance.now()
    const elapsed = () => segment.elapsed + (performance.now() - start) * speed
    let timer: ReturnType<typeof setTimeout>
    function schedule(ms: number) {
      // Browsers overflow delays longer than a signed 32-bit integer.
      const limit = 2147483647
      timer =
        ms > limit
          ? setTimeout(() => schedule(ms - limit), limit)
          : setTimeout(step, Math.ceil(Math.max(0, ms)))
    }
    function step() {
      // Carry timer and render overhead into the next real-time interval
      // without dropping frames recorded at the same instant.
      clock.current = { elapsed: 0 }
      if (realTime && next !== end) {
        clock.current = {
          elapsed: Math.max(0, elapsed() - interval),
          since: performance.now()
        }
      }
      setCursor((previous) =>
        previous === cursor ? { id: next, end } : previous
      )
    }
    schedule((interval - elapsed()) / speed)
    return () => {
      clearTimeout(timer)
      // A pause or speed change keeps the time already spent on this frame.
      segment.elapsed = elapsed()
      segment.since = undefined
    }
  }, [cursor, playing, next, speed, interval, realTime])

  function seek(event?: HistoryEvent) {
    clock.current = { elapsed: 0 }
    setCursor(event ? { id: event.id } : null)
  }

  function playFrom(start: number) {
    clock.current = { elapsed: 0 }
    setCursor({ id: events[start].id, end: events[events.length - 1].id })
  }

  function toggle() {
    if (playing) {
      setCursor({ id: cursor.id })
    } else if (events.length > 1) {
      // At the live edge Play starts at the oldest retained frame.
      if (events[index + 1]) {
        setCursor({ id: events[index].id, end: events[events.length - 1].id })
      } else {
        playFrom(0)
      }
    }
  }

  return {
    events,
    frame,
    index,
    live,
    playing,
    speed,
    setSpeed,
    realTime,
    gap,
    toggleTiming() {
      clock.current = { elapsed: 0 }
      setRealTime(!realTime)
    },
    seek,
    toggle,
    playFrom
  }
}

export type Playback = ReturnType<typeof usePlayback>

export type ReplayListener = (frame: HistoryEvent | null) => void

const useFrameEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect

function AppReplay({
  playback,
  onFrame
}: {
  playback: Playback
  onFrame: ReplayListener
}) {
  const [enabled, setEnabled] = useState(false)
  const frame = enabled && !playback.live ? playback.frame ?? null : null
  // Parent renders can replace an inline listener. Publish only cursor
  // transitions, so a listener can safely update its owner's state.
  const listener = useRef(onFrame)
  useFrameEffect(() => {
    listener.current = onFrame
  }, [onFrame])
  useFrameEffect(() => {
    listener.current(frame)
  }, [frame])
  // Closing an inspector must never strand its owner in a preview.
  useFrameEffect(() => () => listener.current(null), [])

  let hint = 'Graph only'
  if (enabled) {
    hint = frame ? 'Read-only preview' : 'Select a frame or press Play'
  }
  return (
    <div className="dv-app-replay" data-preview={!!frame}>
      <button
        type="button"
        aria-pressed={enabled}
        title="Show the selected snapshot in the app"
        onClick={() => setEnabled(!enabled)}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2" y="3" width="16" height="11" rx="2" />
          <path d="M10 14v3m-4 0h8" />
        </svg>
        Replay app
      </button>
      <span role="status">{hint}</span>
    </div>
  )
}

export function Controls({
  playback,
  onReplayFrame
}: {
  playback: Playback
  onReplayFrame?: ReplayListener
}) {
  const markers = useId()
  const { events, frame, index, live, playing, speed, setSpeed, seek, toggle } =
    playback
  const total = events.length
  const atEnd = index === total - 1
  const playLabel = atEnd ? 'Replay from the beginning' : 'Play from this frame'
  const label = frame ? eventName(frame) : 'No recorded events'
  const showType = frame?.origin === 'derived' || frame?.origin === 'direct'
  return (
    <div className="dv-controls" role="group" aria-label="History playback">
      {onReplayFrame && (
        <AppReplay playback={playback} onFrame={onReplayFrame} />
      )}
      <div className="dv-readout">
        <div
          className="dv-frame"
          aria-live={playing ? 'off' : 'polite'}
          aria-atomic="true"
        >
          {frame && <CauseLabel event={frame} />}
          <strong className="dv-truncate" title={label}>
            {frame && !showType ? eventKey(frame) : label}
          </strong>
          {frame?.request && (
            <span className="dv-sr">{requestLabel(frame)}</span>
          )}
        </div>
        {playback.realTime && !atEnd && (
          <span
            className="dv-count dv-gap"
            title="Recorded gap to the next frame"
          >
            +{playback.gap} ms
          </span>
        )}
        <span className="dv-count">
          {index + 1} / {total}
        </span>
        <button
          type="button"
          className="dv-live"
          aria-label={live ? 'Live' : 'follow latest'}
          aria-pressed={live}
          title={live ? 'Pause at this frame' : 'Return to live state'}
          disabled={!frame}
          onClick={() => seek(live ? frame : undefined)}
        >
          {live ? 'Live' : 'follow latest'}
        </button>
      </div>
      <div className="dv-transport">
        <button
          type="button"
          disabled={index < 1}
          onClick={() => seek(events[index - 1])}
          aria-label="Previous frame"
          title="Previous frame"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M4 4h2v12H4zm12 0L7 10l9 6z" />
          </svg>
        </button>
        <button
          type="button"
          className="dv-play"
          onClick={toggle}
          disabled={total < 2}
          aria-label={playing ? 'Pause' : 'Play'}
          title={playing ? 'Pause' : playLabel}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path
              d={playing ? 'M5 4h4v12H5zm6 0h4v12h-4z' : 'M6 3l11 7-11 7z'}
            />
          </svg>
        </button>
        <button
          type="button"
          disabled={atEnd}
          onClick={() => seek(events[index + 1])}
          aria-label="Next frame"
          title="Next frame"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M14 4h2v12h-2zM4 4l9 6-9 6z" />
          </svg>
        </button>
        <input
          aria-label="History position"
          title="History position · ticks mark mutations and pushes"
          list={markers}
          aria-valuetext={
            total
              ? 'Frame ' + (index + 1) + ' of ' + total + ', ' + label
              : label
          }
          type="range"
          min={1}
          max={Math.max(1, total)}
          value={Math.max(1, index + 1)}
          disabled={total < 2}
          onChange={(event) => seek(events[Number(event.target.value) - 1])}
        />
        <datalist id={markers}>
          {events.map(
            (event, i) =>
              (event.type === 'mutation' || event.origin === 'push') && (
                <option key={event.id} value={i + 1} label={eventKey(event)} />
              )
          )}
        </datalist>
        <button
          type="button"
          className="dv-timing"
          aria-label="Real time"
          aria-pressed={playback.realTime}
          onClick={playback.toggleTiming}
          title={
            playback.realTime
              ? 'Use evenly spaced steps'
              : 'Replay with the original time between events'
          }
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="10" cy="10" r="8" />
            <path d="M10 5v5l3 2" />
          </svg>
          Real time
        </button>
        <select
          aria-label="Playback speed"
          title="Playback speed"
          value={speed}
          onChange={(event) => setSpeed(Number(event.target.value))}
        >
          {[0.5, 1, 2, 4].map((rate) => (
            <option key={rate} value={rate}>
              {rate}×
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
