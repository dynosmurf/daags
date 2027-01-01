import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Network, X } from 'lucide-react'
import { History } from '@daags/core'
import { useEntity, useEntityState, useMutation } from '@daags/hooks'
import {
  activeChat,
  chooseChat,
  connect,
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
        'relay' + (requested ? ' has-room' : '') + (graph ? ' graph-open' : '')
      }
    >
      <h1 className="screen-reader-title">Relay chat</h1>
      <Inbox me={me} active={active.id} open={open} />
      <Thread
        key={me + '/' + active.id}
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
            <StateGraph initialNode="timeline" />
          </Suspense>
        </section>
      )}
    </main>
  )
}
