import { memo, useState } from 'react'
import { useMutation, useReplayFrame } from '@daags/hooks'
import {
  Bookmark,
  BookmarkCheck,
  CheckCheck,
  CircleAlert,
  Clock3,
  Ellipsis,
  Reply
} from 'lucide-react'
import { reactToMessage, resolveSend, type Row } from './state'
import { person, preview, type Message } from './model'
import { Avatar } from './Avatar'
import { Photo } from './Composer'
import { day, IconButton, Modal, Timestamp } from './ui'

type Props = {
  chatId: string
  me: string
  messages: Row[]
  match?: string
  locate: (id: string) => void
  onReply: (id: string) => void
  setError: (error: string) => void
}

const emoji = ['❤️', '👍', '😂', '🔥', '🙌', '🎉']

// Typing a draft shouldn't rerender every bubble in a long conversation.
export const MessageList = memo(function MessageList({
  chatId,
  me,
  messages,
  match,
  locate,
  onReply,
  setError
}: Props) {
  const react = useMutation(reactToMessage)
  const replaying = !!useReplayFrame()
  const resolve = useMutation(resolveSend)
  const [photo, setPhoto] = useState<Message['image']>()
  const [menu, setMenu] = useState<string>()
  const byId = new Map(messages.map((message) => [message.id, message]))
  const target = menu && byId.get(menu)

  function reply(message: Message) {
    setMenu(undefined)
    onReply(message.id)
  }

  function reaction(id: string, symbol?: string) {
    setMenu(undefined)
    setError('')
    react(chatId, id, symbol).catch(() =>
      setError('Could not update this message. Please try again.')
    )
  }

  function row(message: Row, i: number) {
    const mine = message.author === me
    const author = person(message.author)
    const previous = messages[i - 1]
    const separator = !previous || day(message.at) !== day(previous.at)
    const grouped =
      !separator &&
      previous.author === message.author &&
      message.at - previous.at < 5 * 60_000
    const quote = message.replyTo && byId.get(message.replyTo)
    const reactions = Object.entries(message.reactions ?? {}).filter(
      ([, who]) => who.length
    )
    const failed = message.delivery === 'failed'
    return (
      <div key={message.id}>
        {separator && (
          <div className="day">
            <span>{day(message.at)}</span>
          </div>
        )}
        <article
          id={replaying ? undefined : 'msg-' + message.id}
          className={
            'message' +
            (mine ? ' mine' : '') +
            (grouped ? ' grouped' : '') +
            (message.id === match ? ' found' : '')
          }
        >
          {!mine && (
            <div className="byline">
              {!grouped && <Avatar id={message.author} />}
            </div>
          )}
          <div className="message-content">
            {!grouped && (
              <div className="message-meta">
                {!mine && (
                  <strong style={{ color: author.color }}>{author.name}</strong>
                )}
                <Timestamp at={message.at} />
                {mine &&
                  (message.delivery === 'sending' ? (
                    <Clock3 size={13} aria-label="Sending" />
                  ) : (
                    !failed && <CheckCheck size={15} aria-label="Sent" />
                  ))}
              </div>
            )}
            <div className="bubble-row">
              <div className={'bubble' + (message.image ? ' with-image' : '')}>
                {quote && (
                  <button className="quote" onClick={() => locate(quote.id)}>
                    <b>{person(quote.author).name}</b>
                    <span>{preview(quote)}</span>
                  </button>
                )}
                {message.image && (
                  <button
                    className="photo"
                    aria-label="Enlarge image"
                    onClick={() => setPhoto(message.image)}
                  >
                    <Photo image={message.image} />
                  </button>
                )}
                {message.text && <p>{message.text}</p>}
              </div>
              {grouped && mine && message.delivery === 'sending' && (
                <Clock3 size={14} aria-label="Sending" />
              )}
              {!message.delivery && (
                <div className="message-tools">
                  <IconButton
                    label="Message actions"
                    size={18}
                    icon={Ellipsis}
                    onClick={() => setMenu(message.id)}
                  />
                  <IconButton
                    label="Reply"
                    size={16}
                    icon={Reply}
                    onClick={() => reply(message)}
                  />
                  {message.savedBy?.includes(me) && (
                    <BookmarkCheck aria-label="Saved" size={15} />
                  )}
                </div>
              )}
            </div>
            {reactions.length > 0 && (
              <div className="reactions">
                {reactions.map(([symbol, who]) => (
                  <button
                    key={symbol}
                    aria-pressed={who.includes(me)}
                    title={who.map((user) => person(user).name).join(', ')}
                    onClick={() => reaction(message.id, symbol)}
                  >
                    {symbol} <span>{who.length}</span>
                  </button>
                ))}
              </div>
            )}
            {failed && (
              <div className="failed" role="alert">
                <CircleAlert size={14} /> Not sent
                <button onClick={() => resolve(message.id, true)}>Retry</button>
                <button onClick={() => resolve(message.id, false)}>
                  Discard
                </button>
              </div>
            )}
          </div>
        </article>
      </div>
    )
  }

  return (
    <>
      {messages.map(row)}
      {photo && (
        <Modal name="Photo" close={() => setPhoto(undefined)}>
          <Photo image={photo} />
        </Modal>
      )}
      {target && (
        <Modal name="Message actions" close={() => setMenu(undefined)}>
          <p className="excerpt">{preview(target)}</p>
          <div className="quick-reactions">
            {emoji.map((symbol) => (
              <button
                key={symbol}
                aria-pressed={target.reactions?.[symbol]?.includes(me) ?? false}
                onClick={() => reaction(target.id, symbol)}
              >
                {symbol}
              </button>
            ))}
          </div>
          <button className="menu-item" onClick={() => reply(target)}>
            <Reply size={18} />
            Reply
          </button>
          <button className="menu-item" onClick={() => reaction(target.id)}>
            <Bookmark size={18} />
            {target.savedBy?.includes(me)
              ? 'Remove from saved'
              : 'Save message'}
          </button>
        </Modal>
      )}
    </>
  )
})
