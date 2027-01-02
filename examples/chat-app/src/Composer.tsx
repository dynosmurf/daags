import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject
} from 'react'
import { ImagePlus, Reply, Send, Smile, X } from 'lucide-react'
import { useMutation } from '@daags/hooks'
import { sendMessage, type Draft } from './state'
import { person, preview, type Message } from './model'
import { IconButton } from './ui'
import poster from './alpine.svg'

export function Photo({ image }: { image: NonNullable<Message['image']> }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (image !== 'poster') {
      const src = URL.createObjectURL(image)
      setUrl(src)
      return () => URL.revokeObjectURL(src)
    }
  }, [image])
  if (image === 'poster') {
    return <img src={poster} alt="Alpine Weekend camping poster" />
  }
  return url ? <img src={url} alt={image.name} /> : null
}

interface Props {
  draft: Draft
  update: (draft: Draft) => void
  quote?: Message
  input: RefObject<HTMLTextAreaElement>
}

const emoji = [
  '😀',
  '😂',
  '🥹',
  '😍',
  '😎',
  '🤔',
  '🥳',
  '😅',
  '🙌',
  '👍',
  '👋',
  '👏',
  '🙏',
  '🤝',
  '💪',
  '✌️',
  '❤️',
  '🔥',
  '✨',
  '🎉',
  '📸',
  '☕',
  '🌲',
  '🏕️'
]

function fitDraft(field: HTMLTextAreaElement) {
  if (field.clientWidth) {
    field.style.height = 'auto'
    field.style.height = field.scrollHeight + 'px'
  }
}

export function Composer({ draft, update, quote, input }: Props) {
  const send = useMutation(sendMessage)
  const upload = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLDivElement>(null)
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const valid = Boolean(draft.text.trim() || draft.image)

  useLayoutEffect(() => {
    fitDraft(input.current!)
  }, [draft.text, input])

  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    // The default room can mount behind the phone inbox with zero width.
    const field = input.current!
    let width = field.clientWidth
    let frame: number
    const resize = new ResizeObserver(() => {
      if (width !== field.clientWidth) {
        width = field.clientWidth
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => fitDraft(field))
      }
    })
    resize.observe(field)
    return () => {
      resize.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [input])

  useEffect(() => {
    if (!show) {
      return
    }
    const dismiss = (e: Event) => {
      if (!picker.current?.contains(e.target as Node)) {
        setShow(false)
      }
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShow(false)
        input.current?.focus()
      }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [show, input])

  function submit() {
    if (!valid) {
      return
    }
    void send(draft)
    update({ text: '' })
    setShow(false)
    setError('')
    input.current?.focus()
  }

  function insert(symbol: string) {
    const field = input.current!
    const at = field.selectionStart
    const text =
      draft.text.slice(0, at) + symbol + draft.text.slice(field.selectionEnd)
    update({ ...draft, text })
    setShow(false)
    field.focus()
    requestAnimationFrame(() =>
      field.setSelectionRange(at + symbol.length, at + symbol.length)
    )
  }

  function attach(file: File) {
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 2 * 1024 * 1024 ||
      !file.size
    ) {
      setError('Choose a PNG, JPEG or WebP image up to 2 MB.')
      return
    }
    setError('')
    update({ ...draft, image: file })
    input.current?.focus()
  }

  return (
    <div className="composer-wrap">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {quote && (
          <div className="draft-extra">
            <Reply size={17} />
            <span>
              <b>Replying to {person(quote.author).name}</b>
              <small>{preview(quote)}</small>
            </span>
            <IconButton
              size={16}
              label="Cancel reply"
              icon={X}
              onClick={() => update({ ...draft, replyTo: undefined })}
            />
          </div>
        )}
        {draft.image && (
          <div className="draft-extra">
            <Photo image={draft.image} />
            <span>{draft.image.name}</span>
            <IconButton
              label="Remove photo"
              size={16}
              icon={X}
              onClick={() => update({ ...draft, image: undefined })}
            />
          </div>
        )}
        <div className="composer-row">
          <input
            hidden
            aria-label="Attach image file"
            ref={upload}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) {
                attach(file)
              }
              e.target.value = ''
            }}
          />
          <IconButton
            label="Attach a photo"
            icon={ImagePlus}
            size={21}
            onClick={() => upload.current?.click()}
          />
          <textarea
            ref={input}
            placeholder="Write a message…"
            aria-label="Message"
            rows={1}
            value={draft.text}
            onChange={(e) => update({ ...draft, text: e.target.value })}
            onPaste={(e) => {
              const image = e.clipboardData.files[0]
              if (image) {
                e.preventDefault()
                attach(image)
              }
            }}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="picker-wrap" ref={picker}>
            {show && (
              <div className="picker" role="group" aria-label="Emoji">
                {emoji.map((symbol) => (
                  <button
                    key={symbol}
                    type="button"
                    onClick={() => insert(symbol)}
                  >
                    {symbol}
                  </button>
                ))}
              </div>
            )}
            <IconButton
              label="Add emoji"
              icon={Smile}
              size={21}
              aria-expanded={show}
              onClick={() => setShow(!show)}
            />
          </div>
          <IconButton
            type="submit"
            className="send"
            label="Send message"
            icon={Send}
            size={19}
            disabled={!valid}
          />
        </div>
      </form>
    </div>
  )
}
