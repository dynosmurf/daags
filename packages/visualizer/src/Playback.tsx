import { History, type HistoryEvent } from '@daags/core'
import { useEffect, useId, useState, useSyncExternalStore } from 'react'

export function eventName(event: HistoryEvent) {
  return event.type === 'mutation'
    ? 'mutation ' + event.mutation.key
    : (event.async ? 'async ' : '') + event.type + ' ' + event.entity.key
}

export function CauseLabel({ event }: { event: HistoryEvent }) {
  return (
    <span className="dv-cause" data-kind={event.derived ? 'derived' : 'direct'}>
      {event.derived ? 'Derived' : 'Direct'}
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
  const selected = events.findIndex((event) => event.id === cursor?.id)
  const live = selected < 0
  const index = live ? events.length - 1 : selected
  const frame = index >= 0 ? events[index] : undefined
  const next = events[index + 1]?.id
  const playing = !live && cursor?.end !== undefined && next <= cursor.end

  useEffect(() => {
    if (!playing || !cursor) {
      return
    }
    const timer = setTimeout(() => {
      setCursor((previous) =>
        previous === cursor ? { id: next, end: cursor.end } : previous
      )
    }, 1000 / speed)
    return () => clearTimeout(timer)
  }, [cursor, playing, next, speed])

  function seek(event?: HistoryEvent) {
    setCursor(event ? { id: event.id } : null)
  }

  function playFrom(start: number) {
    setCursor({ id: events[start].id, end: events[events.length - 1].id })
  }

  function toggle() {
    if (playing) {
      seek(frame)
    } else if (events.length > 1) {
      // At the live edge Play starts at the oldest retained frame.
      playFrom(events[index + 1] ? index : 0)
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
    seek,
    toggle,
    playFrom
  }
}

export type Playback = ReturnType<typeof usePlayback>

export function Controls({ playback }: { playback: Playback }) {
  const markers = useId()
  const { events, frame, index, live, playing, speed, setSpeed, seek, toggle } =
    playback
  const total = events.length
  const atEnd = index === total - 1
  const playLabel = atEnd ? 'Replay from the beginning' : 'Play from this frame'
  const label = frame ? eventName(frame) : 'No recorded events'
  return (
    <div className="dv-controls" role="group" aria-label="History playback">
      <div className="dv-readout">
        {frame && <CauseLabel event={frame} />}
        <strong
          className="dv-truncate"
          title={label}
          aria-live={playing ? 'off' : 'polite'}
        >
          {label}
        </strong>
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
          title="History position · ticks mark mutations"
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
              event.type === 'mutation' && (
                <option
                  key={event.id}
                  value={i + 1}
                  label={event.mutation.key}
                />
              )
          )}
        </datalist>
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
