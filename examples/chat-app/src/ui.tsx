import {
  useLayoutEffect,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode
} from 'react'
import { X, type LucideIcon } from 'lucide-react'
import { person, type Chat } from './model'
import { Avatar } from './Avatar'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string
  icon: LucideIcon
  size?: number
}
export function IconButton({
  label,
  icon: Icon,
  size = 20,
  className = '',
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={'icon-btn ' + className}
      {...props}
    >
      <Icon aria-hidden="true" size={size} />
    </button>
  )
}

export function Modal({
  name,
  close,
  children
}: {
  name: string
  close: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const dismiss = useRef(close)
  useLayoutEffect(() => {
    dismiss.current = close
  }, [close])

  useLayoutEffect(() => {
    const element = dialog.current!
    const trigger = document.activeElement
    element.showModal()

    // The route listener can rerender the pane during popstate. Keep this
    // listener attached until unmount so a hidden modal never blocks input.
    const navigate = () => dismiss.current()
    const checkPane = () => {
      if (!element.getClientRects().length) {
        dismiss.current()
      }
    }
    window.addEventListener('popstate', navigate)
    window.addEventListener('resize', checkPane)
    return () => {
      window.removeEventListener('popstate', navigate)
      window.removeEventListener('resize', checkPane)
      element.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) {
        trigger.focus({ preventScroll: true })
      }
    }
  }, [])
  return (
    <dialog
      ref={dialog}
      className="popup"
      aria-label={name}
      onCancel={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          close()
        }
      }}
    >
      <div className="popup-inner">
        <header>
          <h2>{name}</h2>
          <IconButton label="Close" icon={X} onClick={close} />
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Members({ chat, me }: { chat: Chat; me: string }) {
  return (
    <ul className="contact-list">
      {chat.members.map((id) => (
        <li key={id} className="contact">
          <Avatar id={id} presence />
          <span>
            {person(id).name} {id === me && <small>(you)</small>}
          </span>
        </li>
      ))}
    </ul>
  )
}

const time = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit'
})
const date = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric'
})
export function day(at: number) {
  const d = new Date(at)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return 'Today'
  }
  now.setDate(now.getDate() - 1)
  if (d.toDateString() === now.toDateString()) {
    return 'Yesterday'
  }
  return date.format(d)
}

export function Timestamp({
  at,
  compact = false
}: {
  at: number
  compact?: boolean
}) {
  const date = new Date(at)
  return (
    <time title={date.toLocaleString()} dateTime={date.toISOString()}>
      {compact && day(at) !== 'Today' ? day(at) : time.format(date)}
    </time>
  )
}
