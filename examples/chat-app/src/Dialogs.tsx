import { useState } from 'react'
import { useEntity, useMutation } from '@daags/hooks'
import { Check } from 'lucide-react'
import { people, toggle } from './model'
import { configure, createChat, demo, switchProfile } from './state'
import { Avatar } from './Avatar'
import { Modal } from './ui'

type Props = { me: string; close: () => void }

export function NewChat({
  me,
  close,
  open
}: Props & { open: (id: string) => void }) {
  const [selected, setSelected] = useState<string[]>([])
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const create = useMutation(createChat)
  const group = selected.length > 1
  const ready = selected.length && (!group || name.trim())
  return (
    <Modal name="New chat" close={close}>
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          if (!ready || pending) {
            return
          }
          const form = event.currentTarget
          setError(false)
          setPending(true)
          try {
            const chat = await create(selected, name)
            if (form.isConnected) {
              open(chat)
              close()
            }
          } catch {
            setPending(false)
            setError(true)
          }
        }}
      >
        <p className="subtle">
          Choose one person or select several for a group.
        </p>
        {group && (
          <input
            className="text-field"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={48}
            aria-label="Group name"
            placeholder="Group name"
            required
          />
        )}
        <div className="contact-list">
          {people
            .filter((p) => p.id !== me)
            .map((p) => (
              <button
                type="button"
                key={p.id}
                className="contact"
                disabled={pending}
                onClick={() => setSelected(toggle(selected, p.id))}
                aria-pressed={selected.includes(p.id)}
              >
                <Avatar id={p.id} presence />
                {p.name}
                {selected.includes(p.id) && (
                  <Check className="check" size={19} />
                )}
              </button>
            ))}
        </div>
        {error && (
          <p className="error" role="alert">
            Could not create the chat. Please try again.
          </p>
        )}
        <button className="primary" disabled={!ready || pending}>
          {group ? 'Create group' : 'Start chat'}
        </button>
      </form>
    </Modal>
  )
}

export function Settings({ me, close }: Props) {
  const options = useEntity(demo)
  const set = useMutation(configure)
  const change = useMutation(switchProfile)
  return (
    <Modal name="Demo settings" close={close}>
      <p className="subtle">
        Messages and photos stay in this browser. Open another tab and choose a
        different profile to chat live.
      </p>
      <label className="option">
        <span>Chat as</span>
        <select
          aria-label="Chat as"
          value={me}
          onChange={(e) => change(e.target.value)}
        >
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="option">
        <span>
          Simulated replies<small>Turn off in both tabs for live chat.</small>
        </span>
        <input
          type="checkbox"
          checked={options?.replies ?? false}
          onChange={(e) => set({ replies: e.target.checked })}
        />
      </label>
      <label className="option">
        <span>
          Fail the next send<small>Try retrying a failed message.</small>
        </span>
        <input
          type="checkbox"
          checked={options?.failNext ?? false}
          onChange={(e) => set({ failNext: e.target.checked })}
        />
      </label>
      <button className="primary" onClick={close}>
        Done
      </button>
    </Modal>
  )
}
