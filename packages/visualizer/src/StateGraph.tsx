import { History, type NodeSnapshot } from '@daags/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Graph } from './Graph'
import {
  Controls,
  eventKey,
  eventTargets,
  requestLabel,
  usePlayback,
  type Playback,
  type ReplayListener
} from './Playback'
import { EventList } from './EventList'
import styles from './viewer.css?inline'

// Inspecting a value should never take down the component being inspected.
function formatDetails(value: unknown) {
  try {
    if (value instanceof Error) {
      return String(value)
    }
    const seen = new WeakSet<object>()
    return JSON.stringify(
      value,
      (_, part) => {
        if (typeof part === 'bigint') {
          return String(part)
        }
        if (part && typeof part === 'object') {
          if (seen.has(part)) {
            return '[Repeated reference]'
          }
          seen.add(part)
        }
        return part
      },
      2
    )
  } catch {
    return '[Unavailable]'
  }
}

function Value({ value }: { value: unknown }) {
  const text = useMemo(() => formatDetails(value), [value])
  return <pre>{text ?? 'undefined'}</pre>
}

// Mark the changed block without traversing application objects again.
function compare(before: string, after: string) {
  let start = 0
  let end = 0
  const limit = Math.min(before.length, after.length)
  while (start < limit && before[start] === after[start]) {
    start++
  }
  while (
    end < limit - start &&
    before[before.length - end - 1] === after[after.length - end - 1]
  ) {
    end++
  }
  // Keep UTF-16 surrogate pairs together when a reaction changes.
  const low = /[\uDC00-\uDFFF]/
  if (start && low.test(before[start])) {
    start--
  }
  if (end && low.test(before[before.length - end])) {
    end--
  }
  return { start, end }
}

function ValueChange({ before, after }: { before: unknown; after: unknown }) {
  const [previous, showPrevious] = useState(false)
  const old = useMemo(() => formatDetails(before) ?? 'undefined', [before])
  const current = useMemo(() => formatDetails(after) ?? 'undefined', [after])
  const { start, end } = useMemo(() => compare(old, current), [old, current])
  const text = previous ? old : current
  const box = useRef<HTMLPreElement>(null)

  useEffect(() => {
    const node = box.current
    const mark = node?.querySelector('mark')
    if (node && mark) {
      // A new message can be hundreds of lines down a timeline.
      node.scrollTop = mark.offsetTop - 30
    }
  }, [previous, text, start])

  return (
    <>
      <div className="dv-value-row">
        <h4>Value</h4>
        <div role="group" aria-label="Compare values">
          <button
            type="button"
            aria-pressed={previous}
            onClick={() => showPrevious(true)}
          >
            Before
          </button>
          <button
            type="button"
            aria-pressed={!previous}
            onClick={() => showPrevious(false)}
          >
            After
          </button>
        </div>
      </div>
      <pre
        ref={box}
        className="dv-comparison"
        data-before={previous}
        tabIndex={0}
        aria-label={previous ? 'Previous value' : 'New value'}
      >
        {text.slice(0, start)}
        <mark>{text.slice(start, text.length - end)}</mark>
        {text.slice(text.length - end)}
      </pre>
    </>
  )
}

function NodeDetails({
  node,
  before,
  frameId
}: {
  node: NodeSnapshot
  before?: NodeSnapshot
  frameId?: number
}) {
  const changed = before && !Object.is(before.value, node.value)
  const status = node.mounts ? node.status : 'unmounted'
  return (
    <>
      <div className="dv-node-title">
        <strong className="dv-node-name">{node.key}</strong>
        <span className="dv-status" data-kind={status}>
          {status}
        </span>
      </div>
      <details className="dv-meta">
        <summary>
          {node.parents.length} {node.parents.length === 1 ? 'input' : 'inputs'}{' '}
          · {node.mounts} {node.mounts === 1 ? 'mount' : 'mounts'}
        </summary>
        {node.parents.length > 0 && <p>Inputs: {node.parents.join(', ')}</p>}
        <p>
          Direct mounts: {node.directMounts}
          {node.listenerCallers.length > 0 &&
            ' (' + node.listenerCallers.join(', ') + ')'}
        </p>
        <p>Pending inputs: {node.pendingParentCount}</p>
        <p>selfStatus: {node.status}</p>
      </details>
      {node.status === 'error' && (
        <p className="dv-error">{formatDetails(node.error)}</p>
      )}
      {changed ? (
        <ValueChange key={frameId} before={before.value} after={node.value} />
      ) : (
        <>
          <h4>Value</h4>
          <Value value={node.value} />
        </>
      )}
    </>
  )
}

function TraceDetails({ playback }: { playback: Playback }) {
  const { events, frame } = playback
  if (!frame || (!frame.request && frame.type !== 'operation')) {
    return null
  }
  const id = frame.request?.id
  const pair =
    id && events.find((event) => event !== frame && event.request?.id === id)
  const target =
    frame.type === 'operation' ? frame.operation.targets.join(', ') : ''
  return (
    <div className="dv-trace" data-kind={frame.origin}>
      <strong>
        {frame.origin[0].toUpperCase() + frame.origin.slice(1)}{' '}
        {requestLabel(frame)}
      </strong>
      <span>
        {eventKey(frame)}
        {target && ' → ' + target}
      </span>
      {pair && (
        <button type="button" onClick={() => playback.seek(pair)}>
          Go to {pair.origin}
        </button>
      )}
      {frame.type === 'operation' && frame.message && (
        <p className="dv-error">{frame.message}</p>
      )}
      {frame.request && !pair && (
        <span className="dv-meta">
          {frame.origin === 'request'
            ? 'No outcome recorded'
            : 'Request outside history'}
        </span>
      )}
    </div>
  )
}

export function StateGraph({
  initialNode,
  onReplayFrame
}: {
  initialNode?: string
  onReplayFrame?: ReplayListener
} = {}) {
  const playback = usePlayback()
  const { events, frame, index, live } = playback
  const [pinned, setPinned] = useState<string | null>(initialNode ?? null)
  const state = live || !frame ? History.capture() : frame.snapshot
  const mutation = frame?.type === 'mutation' ? frame : null
  const focus =
    pinned ?? (frame && !mutation ? eventTargets(frame)[0] ?? null : null)
  const node =
    focus !== null && Object.hasOwn(state, focus) ? state[focus] : null
  const heading = node ? 'Node Details' : 'Details'
  const detailKey = frame?.request
    ? 'request-' + frame.request.id
    : mutation?.id ?? (frame?.type === 'operation' ? frame.id : node?.key)
  const previous = events[index - 1]?.snapshot
  const before =
    node && previous && Object.hasOwn(previous, node.key)
      ? previous[node.key]
      : undefined

  return (
    <div className="daags-viewer">
      <style>{styles}</style>
      <div className="dv-workspace">
        <Graph
          playback={playback}
          state={state}
          selected={pinned}
          select={(key) => setPinned(key === pinned ? null : key)}
        />
        <Controls playback={playback} onReplayFrame={onReplayFrame} />
        <div className="dv-inspector">
          <EventList playback={playback} />
          <section className="dv-details">
            <div className="dv-head">
              <h3>{mutation ? 'Mutation Details' : heading}</h3>
              {pinned !== null && (
                <button
                  type="button"
                  className="dv-unpin"
                  title="Unpin node and follow events"
                  aria-label="Unpin node"
                  onClick={() => setPinned(null)}
                >
                  Unpin
                </button>
              )}
            </div>
            <div
              className="dv-content"
              key={detailKey}
              role="region"
              aria-label={mutation ? 'Mutation details' : 'Node details'}
              tabIndex={0}
            >
              <TraceDetails playback={playback} />
              {mutation && (
                <>
                  <strong className="dv-node-name">
                    {mutation.mutation.key}
                  </strong>
                  <p>Inputs: {mutation.mutation.deps.join(', ') || 'None'}</p>
                  <h4>Arguments</h4>
                  <Value value={mutation.args} />
                </>
              )}
              {node && (
                <>
                  {mutation && <h4>Pinned node</h4>}
                  <NodeDetails
                    frameId={frame?.id}
                    node={node}
                    before={before}
                  />
                </>
              )}
              {!node && !mutation && frame?.type !== 'operation' && (
                <p className="dv-empty">
                  {pinned === null
                    ? 'Select a node to inspect it.'
                    : 'This node is absent from this snapshot.'}
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
