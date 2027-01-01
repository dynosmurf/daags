import { useEffect, useRef, useState } from 'react'
import { Bookmark, ChevronsUpDown, PenSquare, Search, X } from 'lucide-react'
import { useEntity, useReplayFrame } from '@daags/hooks'
import { inbox, savedMessages } from './state'
import { Avatar, ChatAvatar } from './Avatar'
import { IconButton, Timestamp } from './ui'
import { NewChat, Settings } from './Dialogs'
import { lastActivity, person, preview, title, type Chat } from './model'

interface Props {
  me: string
  active: string
  open: (id: string, target?: string) => void
}

function summary(chat: Chat, me: string) {
  const last = chat.messages.at(-1)
  if (!last) {
    return 'Start the conversation'
  }
  const name =
    last.author === me ? 'You' : person(last.author).name.split(' ')[0]
  return (chat.title || last.author === me ? name + ': ' : '') + preview(last)
}

const filters = ['All', 'Unread', 'Groups', 'Saved'] as const
export function Inbox({ me, active, open }: Props) {
  const chats = useEntity(inbox) ?? []
  const replaying = !!useReplayFrame()
  const saved = useEntity(savedMessages) ?? []
  const [tab, setTab] = useState<(typeof filters)[number]>('All')
  const [modal, setModal] = useState<'compose' | 'settings' | null>(null)
  const [query, search] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const term = query.trim().toLowerCase()
  const unreadCount = chats.filter(({ unread }) => unread).length
  const bookmarks = tab === 'Saved'

  useEffect(() => {
    if (replaying) {
      return
    }
    function shortcut(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k' &&
        input.current?.getClientRects().length &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        input.current.select()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [replaying])

  function getRows() {
    if (bookmarks) {
      return saved.map(({ chatId, message }) => ({
        chat: chats.find(({ chat }) => chat.id === chatId)!.chat,
        target: message.id,
        at: message.at,
        subtitle: preview(message),
        unread: 0
      }))
    }
    return chats
      .filter(
        ({ unread, chat }) =>
          (!replaying || chat.members.includes(me)) &&
          (tab !== 'Unread' || unread > 0) &&
          (tab !== 'Groups' || chat.title)
      )
      .map(({ chat, unread }) => ({
        chat,
        target: '',
        at: lastActivity(chat),
        subtitle: summary(chat, me),
        unread
      }))
  }
  const empty = bookmarks
    ? 'Bookmark a message to find it here.'
    : 'You’re all caught up.'
  const rows = getRows().filter(({ chat, subtitle }) =>
    [title(chat, me), subtitle].some((text) =>
      text.toLowerCase().includes(term)
    )
  )
  const close = () => setModal(null)
  return (
    <section className="inbox" aria-label="Conversations">
      <header className="inbox-top">
        <span className="brand" aria-hidden="true">
          <svg
            width="36"
            height="36"
            viewBox="0 0 36 36"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M19 5h6c5 0 9 4 9 9v19l-7-5H17c-6 0-10-4-10-10V14a9 9 0 0 1 9-9z"
              fill="#71d5af"
            />
            <path
              d="M11 2h8a10 10 0 0 1 10 10v1a10 10 0 0 1-10 10h-9l-8 6V12C2 6.5 5.5 2 11 2Z"
              fill="#0a6757"
            />
            <path
              d="M9 13h4m4 0h4"
              stroke="white"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
          Relay
        </span>
        <IconButton
          className="compose-chat"
          label="New chat"
          icon={PenSquare}
          onClick={() => setModal('compose')}
        />
      </header>
      <div className="inbox-controls">
        <div className="search-box">
          <Search size={18} aria-hidden="true" />
          <input
            ref={input}
            aria-label="Search chats"
            placeholder={bookmarks ? 'Search saved messages' : 'Search chats'}
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                search('')
              }
            }}
          />
          {query ? (
            <IconButton
              label="Clear search"
              icon={X}
              size={16}
              onClick={() => search('')}
            />
          ) : (
            <kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} K</kbd>
          )}
        </div>
        <div className="filters" role="group" aria-label="Filter chats">
          {filters.map((name) => (
            <button
              key={name}
              aria-pressed={tab === name}
              onClick={() => {
                setTab(name)
                search('')
              }}
            >
              {name === 'Saved' && <Bookmark size={13} aria-hidden="true" />}
              {name}
              {name === 'Unread' && unreadCount > 0 && (
                <span>{unreadCount}</span>
              )}
            </button>
          ))}
        </div>
      </div>
      <nav
        className="chat-list"
        aria-label={bookmarks ? 'Saved messages' : 'Chats'}
      >
        {rows.map(({ chat, subtitle, unread, target, at }) => (
          <button
            key={target || chat.id}
            className="chat-row"
            aria-current={active === chat.id && !target ? 'page' : undefined}
            onClick={() => open(chat.id, target)}
          >
            <ChatAvatar chat={chat} viewer={me} />
            <span className="row-copy">
              <span className="row-title">
                <strong>{title(chat, me)}</strong>
                <Timestamp at={at} compact />
              </span>
              <span className="row-preview">
                <span>{subtitle}</span>
                {unread > 0 && <b aria-label={unread + ' unread'}>{unread}</b>}
              </span>
            </span>
          </button>
        ))}
        {!rows.length && (
          <p className="empty" role="status">
            {term ? 'No matching chats' : empty}
          </p>
        )}
      </nav>
      <button className="profile" onClick={() => setModal('settings')}>
        <Avatar id={me} presence />
        <span>
          <strong>{person(me).name}</strong>
          <small>Demo settings</small>
        </span>
        <ChevronsUpDown size={18} aria-hidden="true" />
      </button>
      {modal === 'compose' && (
        <NewChat
          me={me}
          open={(id) => {
            setTab('All')
            search('')
            open(id)
          }}
          close={close}
        />
      )}
      {modal === 'settings' && <Settings me={me} close={close} />}
    </section>
  )
}
