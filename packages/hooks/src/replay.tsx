/** @jsxRuntime classic */
import * as React from 'react'
import type { Entity, EntitySnapshot, HistoryEvent } from '@daags/core'

const Frame = React.createContext<HistoryEvent | null>(null)

/** A recorded frame in the preview, or null in the live app. */
export function useReplayFrame() {
  return React.useContext(Frame)
}

const absent: EntitySnapshot<never> = {
  value: null,
  status: 'idle',
  error: null
}

export function recorded<T>(
  frame: HistoryEvent,
  entity: Entity<T, string>
): EntitySnapshot<T> {
  // A node registered after this frame must never leak its current value.
  const { snapshot } = frame
  return Object.hasOwn(snapshot, entity.key)
    ? (snapshot[entity.key] as EntitySnapshot<T>)
    : absent
}

function block(event: React.SyntheticEvent) {
  event.preventDefault()
  event.stopPropagation()
}

// A frame can fall midway through a batch, before a dependent value exists.
// Keep rendering failures in the preview away from the app and the controls.
class Preview extends React.Component<
  { frame: HistoryEvent; children: React.ReactNode },
  { id: number; failed: boolean }
> {
  state = { id: this.props.frame.id, failed: false }

  static getDerivedStateFromProps(
    { frame }: { frame: HistoryEvent },
    { id }: { id: number }
  ) {
    return id === frame.id ? null : { id: frame.id, failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    const { frame, children } = this.props
    if (this.state.failed) {
      return (
        <p role="status" data-daags-replay={frame.id}>
          This frame cannot be displayed. Step to another frame or return to
          live.
        </p>
      )
    }
    return (
      <Frame.Provider value={frame}>
        <div
          data-daags-replay={frame.id}
          style={{ display: 'contents' }}
          {...{ inert: '' }}
          onClickCapture={block}
          onSubmitCapture={block}
          onKeyDownCapture={block}
        >
          <React.Suspense fallback={<p>Loading preview…</p>}>
            {children}
          </React.Suspense>
        </div>
      </Frame.Provider>
    )
  }
}

/**
 * Opt-in middleware for a development inspector. Keep the live tree mounted
 * while a separate read-only view consumes historical DAAGS values. Guard
 * external effects in that view with useReplayFrame.
 */
export function ReplayBoundary({
  frame,
  children,
  preview = children
}: {
  frame: HistoryEvent | null
  children: React.ReactNode
  preview?: React.ReactNode
}) {
  const active = frame?.hasSnapshot ? frame : null
  return (
    <>
      <div hidden={!!active} style={{ display: active ? 'none' : 'contents' }}>
        {children}
      </div>
      {active && <Preview frame={active}>{preview}</Preview>}
    </>
  )
}
