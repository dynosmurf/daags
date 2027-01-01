import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react'
import { useEntity, useMutation, useReplayFrame } from '@daags/hooks'
import {
  ArrowDown,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Info,
  Network,
  Search,
  X
} from 'lucide-react'
import { markRead, timeline, typingName, type Draft, type Row } from './state'
import { peer, title, unread, type Chat } from './model'
import { ChatAvatar } from './Avatar'
import { Composer } from './Composer'
import { MessageList } from './MessageList'
import { IconButton, Members, Modal } from './ui'

type Props = {
  chat: Chat
  me: string
  drafts: Map<string, Draft>
  jump: { chatId: string; id: string } | null
  back: () => void
  graph: boolean
  toggleGraph: () => void
}

// Keep the subscriptions when switching rooms. Only the local controls,
// scroll position and draft belong to the keyed conversation.
export function Thread(props: Props & { replayPending?: Set<string> }) {
  const rows = useEntity(timeline)
  const typing = useEntity(typingName)
  const { chat, me, replayPending } = props
  // activeChat can change one frame before timeline. Never display the
  // previous room's messages under the new heading.
  const stale =
    replayPending &&
    rows?.some((row, index) =>
      row.delivery
        ? !replayPending.has(row.id)
        : chat.messages[index]?.id !== row.id
    )
  return (
    <Conversation
      {...props}
      key={me + '/' + chat.id}
      messages={stale || !rows ? chat.messages : rows}
      typing={stale ? null : typing}
    />
  )
}

function Conversation({
  chat,
  me,
  drafts,
  jump,
  back,
  graph,
  toggleGraph,
  messages,
  typing
}: Props & { messages: Row[]; typing: string | null }) {
  const receipt = useMutation(markRead)
  const replaying = !!useReplayFrame()
  const key = me + '/' + chat.id
  const [draft, setDraft] = useState<Draft>(
    () => drafts.get(key) ?? { text: '' }
  )
  const [details, setDetails] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState<string | null>(null)
  const [selection, setIndex] = useState(0)
  const [away, setAway] = useState(false)
  const graphButton = useRef<HTMLButtonElement>(null)
  const graphWasOpen = useRef(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const last = messages.at(-1)
  const room = title(chat, me)
  const status = peer(chat, me).online ? 'Online' : 'Away'
  const count = chat.messages.length
  const deliveredId = messages[count - 1]?.id
  const unseen = unread(chat, me)
  const term = search?.trim().toLowerCase()
  const matches = term
    ? messages.filter((m) => m.text.toLowerCase().includes(term))
    : []
  const index = Math.min(selection, Math.max(0, matches.length - 1))
  const match = matches[index]?.id
  const lastId = last?.id
  const own = last?.author === me

  useLayoutEffect(() => {
    if (!graph && graphWasOpen.current) {
      graphButton.current?.focus({ preventScroll: true })
    }
    graphWasOpen.current = graph
  }, [graph])

  const update = useCallback(
    (next: Draft) => {
      drafts.set(key, next)
      setDraft(next)
    },
    [drafts, key]
  )

  function bottom() {
    const node = log.current!
    node.scrollTop = node.scrollHeight
    following.current = true
    setAway(false)
  }

  const trackPosition = useCallback(() => {
    const node = log.current!
    following.current =
      node.scrollHeight - node.scrollTop - node.clientHeight < 70
    setAway(!following.current)
  }, [])

  const locate = useCallback(
    (id: string) => {
      const node = document.getElementById('msg-' + id)
      if (node) {
        node.scrollIntoView({ block: 'center' })
        // A jump that leaves scrollTop unchanged won't fire a scroll event.
        trackPosition()
      }
      node?.animate?.(
        [{ backgroundColor: '#ffedb8' }, { backgroundColor: 'transparent' }],
        { duration: 1500 }
      )
    },
    [trackPosition]
  )

  useLayoutEffect(() => {
    if (following.current || own) {
      bottom()
    }
  }, [lastId, own])

  useLayoutEffect(() => {
    // Both the viewport and its content can resize (photos, reactions,
    // delivery errors). Only follow them while reading the newest messages.
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    const resize = new ResizeObserver(() => {
      if (following.current) {
        bottom()
      }
    })
    resize.observe(log.current!)
    resize.observe(content.current!)
    return () => resize.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (jump?.chatId === chat.id) {
      locate(jump.id)
    }
  }, [chat.id, jump, locate])

  useLayoutEffect(() => {
    if (match) {
      locate(match)
    }
  }, [match, locate])

  useEffect(() => {
    const viewport = log.current
    const tail = deliveredId && document.getElementById('msg-' + deliveredId)
    if (replaying || !unseen || !viewport || !tail) {
      return
    }
    let saving = false
    const mark = () => {
      if (saving || document.hidden || !viewport.clientHeight) {
        return
      }
      // A visible log can be scrolled back. Only acknowledge messages once
      // the end of the last delivered row (before the outbox) is in view.
      const bounds = viewport.getBoundingClientRect()
      const { bottom } = tail.getBoundingClientRect()
      if (bottom <= bounds.top || bottom > bounds.bottom + 1) {
        return
      }
      saving = true
      receipt(chat.id, count).catch(() => {
        saving = false
        setError('Could not save read status.')
      })
    }
    const visible =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(mark) : null
    visible?.observe(viewport)
    visible?.observe(content.current!)
    viewport.addEventListener('scroll', mark)
    document.addEventListener('visibilitychange', mark)
    mark()

    return () => {
      viewport.removeEventListener('scroll', mark)
      document.removeEventListener('visibilitychange', mark)
      visible?.disconnect()
    }
  }, [chat.id, count, deliveredId, unseen, receipt, replaying])

  const reply = useCallback(
    (id: string) => {
      update({ text: '', ...drafts.get(key), replyTo: id })
      requestAnimationFrame(() => input.current?.focus())
    },
    [drafts, key, update]
  )

  return (
    <section className="thread" aria-label={room}>
      <header className="thread-top">
        <IconButton
          className="back"
          icon={ArrowLeft}
          onClick={back}
          label="Back to chats"
        />
        <button className="chat-identity" onClick={() => setDetails(true)}>
          <ChatAvatar chat={chat} viewer={me} />
          <span>
            <strong>{room}</strong>
            <small>
              {chat.title ? chat.members.length + ' members' : status}
            </small>
          </span>
        </button>
        <IconButton
          label="Search messages"
          icon={Search}
          aria-pressed={search !== null}
          onClick={() => setSearch(search === null ? '' : null)}
        />
        <IconButton
          label="Chat details"
          className="details-button"
          icon={Info}
          onClick={() => setDetails(true)}
        />
        <button
          ref={graphButton}
          className="graph-button"
          onClick={toggleGraph}
          aria-label="State graph"
          aria-expanded={graph}
        >
          <Network size={17} />
          <span>State graph</span>
        </button>
      </header>
      {search !== null && (
        <div className="thread-search">
          <Search size={17} />
          <input
            autoFocus
            type="search"
            placeholder="Search messages"
            aria-label="Find in conversation"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setIndex(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearch(null)
              }
              if (e.key === 'Enter' && matches.length) {
                setIndex((index + 1) % matches.length)
              }
            }}
          />
          {term && (
            <small role="status">
              {matches.length
                ? index + 1 + ' of ' + matches.length
                : 'No results'}
            </small>
          )}
          <IconButton
            label="Previous match"
            icon={ChevronUp}
            disabled={!matches.length}
            onClick={() =>
              setIndex((index - 1 + matches.length) % matches.length)
            }
          />
          <IconButton
            label="Next match"
            icon={ChevronDown}
            disabled={!matches.length}
            onClick={() => setIndex((index + 1) % matches.length)}
          />
          <IconButton
            label="Close message search"
            icon={X}
            onClick={() => setSearch(null)}
          />
        </div>
      )}
      <div className="scroll-space">
        <div
          className="message-log"
          role="log"
          tabIndex={0}
          aria-label="Messages"
          ref={log}
          onScroll={trackPosition}
        >
          <div ref={content} className="message-list">
            <MessageList
              chatId={chat.id}
              me={me}
              messages={messages}
              match={match}
              locate={locate}
              onReply={reply}
              setError={setError}
            />
            {!messages.length && (
              <div className="start-here">
                <ChatAvatar chat={chat} viewer={me} />
                <h2>{room}</h2>
                <p>Start the conversation with a message below.</p>
              </div>
            )}
          </div>
        </div>
        {away && (
          <button className="latest" onClick={bottom}>
            <ArrowDown size={15} /> Latest messages
          </button>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="typing" role="status">
        {typing && (
          <>
            <span>•••</span> {typing} is typing…
          </>
        )}
      </div>
      {replaying ? (
        <p className="replay-notice">App replay · Read only</p>
      ) : (
        <Composer
          key={key}
          draft={draft}
          update={update}
          input={input}
          quote={messages.find((m) => m.id === draft.replyTo)}
        />
      )}
      {details && (
        <Modal name={room} close={() => setDetails(false)}>
          <p className="subtle">
            {chat.members.length} members · {count} messages
          </p>
          <Members chat={chat} me={me} />
        </Modal>
      )}
    </section>
  )
}
