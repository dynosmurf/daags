import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Network, X } from 'lucide-react'
import { History, type HistoryEvent } from '@daags/core'
import {
  ReplayBoundary,
  useEntity,
  useEntityState,
  useMutation
} from '@daags/hooks'
import {
  activeChat,
  chooseChat,
  connect,
  outbox,
  roomId,
  viewer,
  workspace,
  type Draft
} from './state'
import { Inbox } from './Inbox'
import { Thread } from './Thread'
import { IconButton } from './ui'

function GraphUnavailable() {
  return (
    <p className="empty" role="alert">
      Could not load the state graph. You can close this panel and keep
      chatting.
    </p>
  )
}

const StateGraph = lazy(async () => {
  // Browsers can cache rejected module imports for the life of the page.
  // Defer the first request while offline. An already loaded graph still works.
  if (navigator.onLine === false) {
    await new Promise<void>((resolve) => {
      window.addEventListener('online', () => resolve(), { once: true })
    })
  }
  try {
    return { default: (await import('@daags/visualizer')).StateGraph }
  } catch {
    return { default: GraphUnavailable }
  }
})

// Render the same inbox and thread without starting another connection,
// mounting another inspector or exposing the live composer's draft.
function RecordedChat() {
  const me = useEntity(viewer)
  const active = useEntity(activeChat)
  const data = useEntityState(workspace)
  const queue = useEntity(outbox)
  const drafts = useRef(new Map<string, Draft>())
  if (data.status === 'error') {
    return <p className="replay-placeholder">Chat storage was unavailable.</p>
  }
  if (!active || !me || !active.members.includes(me)) {
    return <p className="replay-placeholder">Opening chats…</p>
  }
  const pending = new Set(
    queue
      ?.filter(
        ({ chatId, message }) => chatId === active.id && message.author === me
      )
      .map(({ message }) => message.id)
  )
  return (
    <>
      <Inbox me={me} active={active.id} open={() => {}} />
      <Thread
        replayPending={pending}
        chat={active}
        me={me}
        drafts={drafts.current}
        jump={null}
        back={() => {}}
        graph
        toggleGraph={() => {}}
      />
    </>
  )
}

export function App() {
  useEffect(connect, [])
  // Record the session from first mount, but only load D3 when requested.
  useEffect(() => History.subscribe(() => {}), [])
  const me = useEntity(viewer)
  const requested = useEntity(roomId)
  const active = useEntity(activeChat)
  const data = useEntityState(workspace)
  const select = useMutation(chooseChat)
  const [graph, setGraph] = useState(false)
  const [frame, setFrame] = useState<HistoryEvent | null>(null)
  const preview = graph ? frame : null
  const [jump, setJump] = useState<{ chatId: string; id: string } | null>(null)
  const drafts = useRef(new Map<string, Draft>())

  function open(id: string, target?: string) {
    select(id)
    setJump(target ? { chatId: id, id: target } : null)
  }

  if (data.status === 'error') {
    return (
      <main className="loading" role="alert">
        <p>Relay could not open this browser’s local chat storage.</p>
        <button className="primary" onClick={() => workspace.refresh()}>
          Retry
        </button>
      </main>
    )
  }
  if (!active || !me) {
    return (
      <main className="loading" role="status">
        Opening chats…
      </main>
    )
  }

  return (
    <main
      className={
        'relay' +
        (requested ? ' has-room' : '') +
        (graph ? ' graph-open' : '') +
        (preview ? ' replaying' : '')
      }
    >
      <h1 className="screen-reader-title">Relay chat</h1>
      <ReplayBoundary frame={preview} preview={<RecordedChat />}>
        <Inbox me={me} active={active.id} open={open} />
        <Thread
          chat={active}
          me={me}
          drafts={drafts.current}
          jump={jump}
          back={() => {
            select(null)
            setJump(null)
          }}
          graph={graph}
          toggleGraph={() => setGraph(!graph)}
        />
      </ReplayBoundary>
      {graph && (
        <section
          aria-label="DAAGS state graph"
          className="graph-panel"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setGraph(false)
            }
          }}
        >
          <header>
            <Network size={20} />
            <h2>DAAGS state graph</h2>
            <IconButton
              icon={X}
              autoFocus
              label="Close graph"
              onClick={() => setGraph(false)}
            />
          </header>
          <Suspense
            fallback={
              <p className="empty" role="status">
                {navigator.onLine === false
                  ? 'The state graph will load when you reconnect.'
                  : 'Opening graph…'}
              </p>
            }
          >
            <StateGraph initialNode="timeline" onReplayFrame={setFrame} />
          </Suspense>
        </section>
      )}
    </main>
  )
}
