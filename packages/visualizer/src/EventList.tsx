import type { HistoryEvent } from '@daags/core'
import { useEffect, useId, useRef, useState } from 'react'
import {
  CauseLabel,
  eventKey,
  eventName,
  eventType,
  requestLabel,
  type Playback
} from './Playback'

// Newest first, as in the flat list. The original index stays visible even
// when two actions interleave and their frames appear in different groups.
function groupEvents(events: HistoryEvent[]) {
  const groups = new Map<number, number[]>()
  for (let i = events.length - 1; i >= 0; i--) {
    const { id } = events[i].cause
    const group = groups.get(id)
    if (group) {
      group.push(i)
    } else {
      groups.set(id, [i])
    }
  }
  return groups
}

function EventRow({ playback, index }: { playback: Playback; index: number }) {
  const event = playback.events[index]
  const active = playback.index === index
  const row = useRef<HTMLButtonElement>(null)
  const description = useId()
  const label = eventName(event)
  const detail = event.request ? requestLabel(event) : eventType(event)
  const title = [
    label,
    requestLabel(event),
    event.cause.type + ' ' + event.cause.key
  ]
    .filter(Boolean)
    .join(' · ')

  useEffect(() => {
    if (!active || !row.current) {
      return
    }
    // Only move the history list. scrollIntoView also moves the calendar
    // page when its inspector is below the fold.
    const list = row.current.closest<HTMLElement>('.dv-list')!
    const bounds = list.getBoundingClientRect()
    const item = row.current.getBoundingClientRect()
    const header = row.current
      .closest('.dv-group')
      ?.querySelector('.dv-group-bar')
    const top = bounds.top + (header?.clientHeight ?? 0)
    if (item.top < top) {
      list.scrollTop += item.top - top
    } else if (item.bottom > bounds.bottom) {
      list.scrollTop += item.bottom - bounds.bottom
    }
  }, [active, event.id, playback.live])

  return (
    <div className="dv-event">
      <button
        type="button"
        ref={row}
        aria-current={active ? 'step' : undefined}
        aria-describedby={description}
        title={title}
        onClick={() => playback.seek(event)}
      >
        <span className="dv-sr">{eventType(event)} </span>
        <strong className="dv-truncate">{eventKey(event)}</strong>
      </button>
      <span id={description} className="dv-event-info">
        <CauseLabel event={event} />
        {detail !== event.origin && (
          <span className="dv-truncate">{detail}</span>
        )}
        <span className="dv-count">
          <span className="dv-sr"> Frame </span>
          {index + 1}
        </span>
      </span>
    </div>
  )
}

function Group({
  playback,
  indices
}: {
  playback: Playback
  indices: number[]
}) {
  const { events, frame } = playback
  const { cause } = events[indices[0]]
  const current = frame?.cause.id === cause.id
  const [closed, setClosed] = useState(false)
  const selected = current ? frame.id : null
  useEffect(() => {
    if (selected !== null) {
      setClosed(false)
    }
  }, [selected])

  const name = cause.type + ' ' + cause.key
  return (
    <div className="dv-group">
      <div className="dv-group-bar" data-current={current}>
        <button
          type="button"
          aria-expanded={!closed}
          title={name}
          className="dv-group-head"
          onClick={() => setClosed(!closed)}
        >
          <svg aria-hidden="true" viewBox="0 0 16 16">
            <path d="m6 4 4 4-4 4" />
          </svg>
          <span className="dv-truncate">
            <span className="dv-group-type">{cause.type} </span>
            {cause.key}
          </span>
          <span className="dv-total">
            {' '}
            {indices.length}
            <span className="dv-sr">
              {indices.length === 1 ? ' frame' : ' frames'}
            </span>
          </span>
        </button>
        {indices.length > 1 && (
          <button
            type="button"
            className="dv-start"
            aria-label={'Play from ' + name}
            title={'Play from ' + name}
            onClick={() => {
              setClosed(false)
              playback.playFrom(indices[indices.length - 1])
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 2l10 6L4 14Z" />
            </svg>
          </button>
        )}
      </div>
      {!closed &&
        indices.map((index) => (
          <EventRow key={events[index].id} playback={playback} index={index} />
        ))}
    </div>
  )
}

export function EventList({ playback }: { playback: Playback }) {
  const [grouped, setGrouped] = useState(true)
  const { events } = playback
  return (
    <section className="dv-history" aria-label="State events">
      <div className="dv-head">
        <h3>History</h3>
        <button
          type="button"
          title="Group by cause"
          aria-label="Group by cause"
          aria-pressed={grouped}
          className="dv-group-toggle"
          onClick={() => setGrouped(!grouped)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2 3h12M6 8h8m-8 5h8M2 8h.1M2 13h.1" />
          </svg>
          <span>Group</span>
        </button>
      </div>
      <div className="dv-list">
        {!events.length && <p className="dv-empty">No snapshots yet.</p>}
        {grouped &&
          [...groupEvents(events)].map(([id, indices]) => (
            <Group key={id} playback={playback} indices={indices} />
          ))}
        {!grouped &&
          events
            .map((event, index) => (
              <EventRow key={event.id} playback={playback} index={index} />
            ))
            .reverse()}
      </div>
    </section>
  )
}
