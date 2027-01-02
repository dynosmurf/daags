import { Entity, History, Mutation, State } from '@daags/core'
import {
  freezeWorkspace,
  lastActivity,
  newChat,
  newId,
  person,
  toggle,
  unread,
  type Chat,
  type Message,
  type Workspace
} from './model'
import { edit, load } from './store'

let current: Workspace | undefined
let channel: BroadcastChannel | undefined

// Session storage is optional. Browsers can deny access even on a read.
function preference(key: string, value?: string) {
  try {
    if (value !== undefined) {
      sessionStorage.setItem(key, value)
    }
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

const profileKey = 'relay.profile'
const repliesKey = 'relay.replies'
const selected = () => new URL(location.href).searchParams.get('room')

export const viewer = new State(
  'viewer',
  person(preference(profileKey) ?? '')?.id ?? 'alex'
)
export const roomId = new Entity('roomId', [], selected)
// Each IndexedDB transaction returns an independent workspace. Freeze that
// owned result once, then reuse its read-only messages in every projection.
const immutable = { immutable: true }
export const workspace = new Entity(
  'workspace',
  [],
  () => current ?? load().then(freezeWorkspace),
  immutable
)

// Storage returns fresh objects even for unchanged rooms. Only use these
// checks to prove a change. Matching IDs can still hide edits and reactions.
function changedTail(a: Message[], b: Message[]) {
  return a.length !== b.length || a.at(-1)?.id !== b.at(-1)?.id
}

function changedRoom(a: Chat, b: Chat) {
  return (
    a.id !== b.id ||
    changedTail(a.messages, b.messages) ||
    a.members.some((id) => a.read[id] !== b.read[id])
  )
}

export const inbox = new Entity(
  'inbox',
  [workspace, viewer],
  ([data, who]) => {
    const me = who.getState()!
    return data
      .getState()!
      .chats.filter((chat) => chat.members.includes(me))
      .sort((a, b) => lastActivity(b) - lastActivity(a))
      .map((chat) => ({ chat, unread: unread(chat, me) }))
  },
  {
    ...immutable,
    equals(a, b) {
      if (
        a.length !== b.length ||
        a.some(
          ({ chat, unread }, i) =>
            unread !== b[i].unread || changedRoom(chat, b[i].chat)
        )
      ) {
        return false
      }
      return undefined
    }
  }
)

export const activeChat = new Entity(
  'activeChat',
  [workspace, viewer, roomId],
  ([data, who, id]) => {
    // The default follows creation order. Incoming messages can reorder the
    // sidebar, but must never move the composer into a different chat.
    const rooms = data
      .getState()!
      .chats.filter((chat) => chat.members.includes(who.getState()!))
    return rooms.find((chat) => chat.id === id.getState()) ?? rooms[0]
  },
  {
    ...immutable,
    equals: (a, b) => (changedRoom(a, b) ? false : undefined)
  }
)

export const savedMessages = new Entity(
  'savedMessages',
  [inbox, viewer],
  ([list, who]) =>
    list
      .getState()!
      .flatMap(({ chat }) =>
        chat.messages
          .filter((message) => message.savedBy?.includes(who.getState()!))
          .map((message) => ({ chatId: chat.id, message }))
      )
      .sort((a, b) => b.message.at - a.message.at),
  immutable
)

export type Row = Message & { delivery?: 'sending' | 'failed' }
type Pending = { chatId: string; message: Message; failed: boolean }
const pending = new Map<string, Pending>()
export const outbox = new Entity('outbox', [], () => [...pending.values()])

export const timeline = new Entity(
  'timeline',
  [activeChat, viewer, outbox],
  ([room, who, queue]): Row[] => {
    const chat = room.getState()!
    const rows: Row[] = [...chat.messages]
    for (const { chatId, message, failed } of queue.getState()!) {
      if (
        chat.id === chatId &&
        message.author === who.getState() &&
        !chat.messages.some((m) => m.id === message.id)
      ) {
        rows.push({ ...message, delivery: failed ? 'failed' : 'sending' })
      }
    }
    return rows
  },
  {
    ...immutable,
    equals: (a, b) => (changedTail(a, b) ? false : undefined)
  }
)

const settings = {
  replies: preference(repliesKey) !== 'false',
  failNext: false
}
export const demo = new Entity('demo', [], () => settings)
export const configure = new Mutation(
  'configure',
  [demo],
  ({ demo }, patch: Partial<typeof settings>) => {
    Object.assign(settings, patch)
    if (patch.replies !== undefined) {
      preference(repliesKey, String(patch.replies))
    }
    demo.refresh()
  }
)

function navigate(id: string | null) {
  const url = new URL(location.href)
  if (id) {
    url.searchParams.set('room', id)
  } else {
    url.searchParams.delete('room')
  }
  if (url.href !== location.href) {
    history.pushState(null, '', url)
    roomId.refresh()
  }
}

export const chooseChat = new Mutation(
  'chooseChat',
  [roomId],
  (_, id: string | null) => navigate(id)
)

export const switchProfile = new Mutation(
  'switchProfile',
  [viewer, roomId],
  ({ viewer }, id: string) => {
    if (person(id)) {
      viewer.set(id)
      preference(profileKey, id)
    }
  }
)

function publish(data: Workspace, source?: string) {
  // A slower read from another tab must not roll back a more recent local write.
  if (data.version > (current?.version ?? -1)) {
    current = freezeWorkspace(data)
    if (source) {
      History.push(source, [workspace], () => workspace.refresh())
    } else {
      workspace.refresh()
    }
  }
}

function share(data: Workspace) {
  publish(data)
  channel?.postMessage('changed')
}

async function save(change: (data: Workspace) => void) {
  const publishChange = History.bindCause(share)
  const data = await History.request('save', [workspace], () => edit(change))
  publishChange(data)
}

function getChat(data: Workspace, id: string, user: string) {
  const chat = data.chats.find((c) => c.id === id && c.members.includes(user))
  if (!chat) {
    throw new Error('Conversation unavailable')
  }
  return chat
}

export const createChat = new Mutation(
  'createChat',
  [workspace, viewer],
  async ({ viewer }, members: string[], title: string) => {
    const user = viewer.getState()!
    let id = ''
    await save(({ chats }) => {
      id = newChat(chats, user, members, title).id
    })
    return id
  }
)

export const markRead = new Mutation(
  'markRead',
  [workspace, viewer],
  ({ viewer }, id: string, count: number) => {
    const user = viewer.getState()!
    return save((data) => {
      const room = getChat(data, id, user)
      room.read[user] = Math.max(
        room.read[user] ?? 0,
        Math.min(count, room.messages.length)
      )
    })
  }
)

export const reactToMessage = new Mutation(
  'reactToMessage',
  [workspace, viewer],
  ({ viewer }, chatId: string, id: string, emoji?: string) => {
    const user = viewer.getState()!
    return save((data) => {
      const message = getChat(data, chatId, user).messages.find(
        (m) => m.id === id
      )!
      if (emoji) {
        message.reactions ??= {}
        message.reactions[emoji] = toggle(message.reactions[emoji], user)
      } else {
        message.savedBy = toggle(message.savedBy, user)
      }
    })
  }
)

const responders = new Map<string, { sender: string; id: string }>()
const typing = new Entity('typing', [], () => Object.fromEntries(responders))
export const typingName = new Entity(
  'typingName',
  [activeChat, viewer, typing],
  ([room, who, senders]) => {
    const user = senders.getState()![room.getState()!.id]?.sender
    return user && user !== who.getState()
      ? person(user).name.split(' ')[0]
      : null
  }
)

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

// Only answer the latest message in a burst. An intervening human reply wins.
async function simulateReply(chatId: string, sent: Message) {
  const updateTyping = () =>
    History.push('typing', [typing], () => typing.refresh())
  const chat = getChat(current!, chatId, sent.author)
  const sender = chat.members.find((id) => id !== sent.author)!
  responders.set(chatId, { sender, id: sent.id })
  updateTyping()
  try {
    await wait(1800)
    if (
      !settings.replies ||
      viewer.getState() !== sent.author ||
      responders.get(chatId)?.id !== sent.id
    ) {
      return
    }
    let added = false
    const reply = await edit((data) => {
      const room = getChat(data, chatId, sender)
      if (room.messages.at(-1)?.id !== sent.id) {
        return
      }
      const replies = [
        'Sounds good to me!',
        'Got it, thanks! 🙌',
        'Let me check and get back to you.',
        'Perfect!'
      ]
      let text = replies[room.messages.length % replies.length]
      if (sent.image) {
        text = 'Love this photo!'
      } else if (/^(hi|hey|hello)\b/i.test(sent.text)) {
        text = 'Hey! 👋 How’s it going?'
      }
      room.messages.push({
        id: newId(),
        author: sender,
        at: Date.now(),
        text
      })
      added = true
    })
    // A human reply can win the race in storage before the tab notification.
    publish(reply, added ? 'incomingMessage' : undefined)
    if (added) {
      channel?.postMessage('changed')
    }
  } finally {
    if (responders.get(chatId)?.id === sent.id) {
      responders.delete(chatId)
      updateTyping()
    }
  }
}

async function deliver(item: Pending) {
  const publishMessage = History.bindCause(share)
  const updateOutbox = History.bindCause(() => outbox.refresh())
  const { chatId, message } = item
  const fail = settings.failNext
  if (fail) {
    settings.failNext = false
    demo.refresh()
  }
  pending.set(message.id, item)
  updateOutbox()
  try {
    const result = await History.request('deliver', [outbox], async () => {
      await wait(400)
      if (fail) {
        throw new Error('Simulated connection failure')
      }
      return edit((data) => {
        const room = getChat(data, chatId, message.author)
        if (!room.messages.some((m) => m.id === message.id)) {
          // A late retry belongs after messages delivered in the meantime.
          room.messages.push({ ...message, at: Date.now() })
        }
      })
    })
    publishMessage(result)
    pending.delete(message.id)
    if (settings.replies) {
      // A failed simulated reply must never mark a committed send as failed.
      simulateReply(chatId, message).catch(() => {})
    }
  } catch {
    item.failed = true
  } finally {
    updateOutbox()
  }
}

export type Draft = { text: string; replyTo?: string; image?: File }

export const sendMessage = new Mutation(
  'sendMessage',
  [activeChat, viewer, outbox],
  ({ activeChat, viewer }, draft: Draft) => {
    const text = draft.text.trim()
    if (!text && !draft.image) {
      return
    }
    return deliver({
      chatId: activeChat.getState()!.id,
      message: {
        ...draft,
        text,
        id: newId(),
        author: viewer.getState()!,
        at: Date.now()
      },
      failed: false
    })
  }
)

export const resolveSend = new Mutation(
  'resolveSend',
  [outbox, viewer],
  ({ viewer }, id: string, retry: boolean) => {
    const item = pending.get(id)
    if (!item?.failed || item.message.author !== viewer.getState()) {
      return
    }
    if (retry) {
      return deliver({ ...item, failed: false })
    }
    pending.delete(id)
    outbox.refresh()
  }
)

// Pass invalidations across tabs. Messages and attachments stay in IndexedDB.
export function connect() {
  const pop = () => roomId.refresh()
  const reload = (event: Event) =>
    load()
      .then((data) =>
        publish(data, event.type === 'message' ? 'otherTab' : undefined)
      )
      .catch(() => workspace.refresh())
  window.addEventListener('popstate', pop)
  window.addEventListener('focus', reload)
  try {
    if (typeof BroadcastChannel === 'function') {
      channel = new BroadcastChannel('daags-chat')
      channel.onmessage = reload
    }
  } catch {
    // In restrictive browsing contexts, refresh when the tab regains focus.
  }
  return () => {
    window.removeEventListener('popstate', pop)
    window.removeEventListener('focus', reload)
    channel?.close()
    channel = undefined
  }
}
