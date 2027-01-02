import { IDBFactory } from 'fake-indexeddb'
import { webcrypto } from 'node:crypto'
import { History } from '@daags/core'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { load, edit } from '../src/store'
import { newChat, unread } from '../src/model'
import {
  activeChat,
  chooseChat,
  configure,
  createChat,
  demo,
  inbox,
  markRead,
  reactToMessage,
  resolveSend,
  savedMessages,
  sendMessage,
  switchProfile,
  timeline,
  typingName,
  viewer,
  workspace
} from '../src/state'

const pick = chooseChat.getFn()
const send = sendMessage.getFn()
const profile = switchProfile.getFn()
const config = configure.getFn()
const resolve = resolveSend.getFn()
const roots = [inbox, timeline, typingName, demo, savedMessages]

beforeAll(async () => {
  const address = new URL('http://localhost/chat/')
  const tab = new Map<string, string>()
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('sessionStorage', {
    getItem: tab.get.bind(tab),
    setItem: tab.set.bind(tab)
  })
  vi.stubGlobal('location', address)
  vi.stubGlobal('history', {
    pushState(_: unknown, __: string, url: URL) {
      address.href = url.href
    }
  })
  vi.useFakeTimers({ toFake: ['setTimeout'] })
  roots.forEach((node) => node.mount())
  await workspace.pendingPromise
})

beforeEach(() => {
  profile('alex')
  pick('weekend')
  config({ replies: false, failNext: false })
})

afterAll(() => {
  roots.forEach((node) => node.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('renders the active profile’s inbox and rejects a link outside its membership', () => {
  expect(
    inbox.getState()!.find(({ chat }) => chat.id === 'studio')?.unread
  ).toBe(1)
  pick('nina')
  profile('maya')
  expect(activeChat.getState()!.id).toBe('weekend')
  expect(inbox.getState()!.some(({ chat }) => chat.id === 'nina')).toBe(false)
})

it('keeps a pending send with its author and chat after switching both', async () => {
  History.clear()
  const task = send({ text: '  Meet at eight  ' })
  expect(timeline.getState()!.at(-1)).toMatchObject({
    text: 'Meet at eight',
    delivery: 'sending'
  })
  pick('nina')
  profile('nina')
  expect(timeline.getState()!.some((m) => m.text === 'Meet at eight')).toBe(
    false
  )
  await vi.advanceTimersByTimeAsync(400)
  await task
  const db = await load()
  expect(
    db.chats.find((chat) => chat.id === 'weekend')!.messages.at(-1)
  ).toMatchObject({ text: 'Meet at eight', author: 'alex' })
  expect(activeChat.getState()!.id).toBe('nina')
  expect(viewer.getState()).toBe('nina')
  // The delivery belongs to the original send, even after profile/navigation mutations.
  const { cause } = History.events[0]
  expect(cause.key).toBe('sendMessage')
  const chain = History.events.filter((event) => event.cause.id === cause.id)
  const [started, finished] = chain.filter((event) => event.request)
  expect(started).toMatchObject({
    origin: 'request',
    operation: { key: 'deliver', targets: ['outbox'] }
  })
  expect(finished.origin).toBe('response')
  expect(finished.request).toBe(started.request)
  expect(chain).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ entity: { key: 'outbox' }, derived: false }),
      expect.objectContaining({ entity: { key: 'timeline' }, derived: true }),
      expect.objectContaining({ entity: { key: 'workspace' }, derived: false })
    ])
  )
})

it('ignores blank sends and retries a failed message exactly once', async () => {
  const count = timeline.getState()!.length
  config({ failNext: true })
  await send({ text: '   ' })
  expect(timeline.getState()).toHaveLength(count)
  History.clear()
  const task = send({ text: 'Retry once', replyTo: 'weekend-3' })
  await vi.advanceTimersByTimeAsync(400)
  await task
  const failed = timeline.getState()!.at(-1)!
  expect(failed.delivery).toBe('failed')
  expect(activeChat.getState()!.messages).toHaveLength(count)
  expect(demo.getState()!.failNext).toBe(false)
  const first = resolve(failed.id, true)
  const duplicate = resolve(failed.id, true)
  await vi.advanceTimersByTimeAsync(400)
  await Promise.all([first, duplicate])
  expect(timeline.getState()).toHaveLength(count + 1)
  expect(timeline.getState()!.at(-1)).toMatchObject({
    id: failed.id,
    replyTo: 'weekend-3'
  })
  expect(timeline.getState()!.at(-1)!.delivery).toBeUndefined()
  const attempts = History.events.filter((event) => event.request)
  expect(attempts.map((event) => event.origin)).toEqual([
    'request',
    'error',
    'request',
    'response'
  ])
  expect(attempts[0].request).toBe(attempts[1].request)
  expect(attempts[0].request?.id).not.toBe(attempts[2].request?.id)
  expect(attempts[2].request).toBe(attempts[3].request)
})

it('stores reactions and bookmarks per message and profile', async () => {
  const change = reactToMessage.getFn()
  await change('weekend', 'weekend-2', '👍')
  await change('weekend', 'weekend-2')
  expect(timeline.getState()![2].reactions?.['👍']).toEqual(['alex'])
  expect(
    savedMessages.getState()!.some(({ message }) => message.id === 'weekend-2')
  ).toBe(true)
  profile('leo')
  expect(
    savedMessages.getState()!.some(({ message }) => message.id === 'weekend-2')
  ).toBe(false)
  profile('alex')
  await change('weekend', 'weekend-2', '👍')
  await change('weekend', 'weekend-2')
  expect(timeline.getState()![2].reactions?.['👍']).toEqual([])
})

it('does not mark later arrivals read when an older read receipt finishes', async () => {
  pick('nina')
  const count = activeChat.getState()!.messages.length
  const rows = timeline.getState()
  await markRead.getFn()('nina', count)
  expect(activeChat.getState()!.read.alex).toBe(count)
  expect(timeline.getState()).toBe(rows)
  await markRead.getFn()('nina', count - 1)
  const chat = activeChat.getState()!
  expect(unread(chat, 'alex')).toBe(0)
  const incoming = {
    id: 'incoming',
    at: Date.now(),
    text: 'new',
    author: 'nina'
  }
  expect(
    unread({ ...chat, messages: [...chat.messages, incoming] }, 'alex')
  ).toBe(1)
})

it('reuses direct conversations and creates named groups for their members', async () => {
  const create = createChat.getFn()
  expect(await create(['maya'], '')).toBe('maya')
  const id = await create(['ira', 'sam'], 'Field trip')
  pick(id)
  expect(activeChat.getState()).toMatchObject({
    title: 'Field trip',
    members: ['alex', 'ira', 'sam']
  })
  profile('maya')
  expect(activeChat.getState()!.id).not.toBe(id)
})

it('creates chats, sends and simulates replies without randomUUID', async () => {
  vi.stubGlobal('crypto', {
    getRandomValues: webcrypto.getRandomValues.bind(webcrypto)
  })
  try {
    const id = await createChat.getFn()(['maya', 'leo'], 'Local network')
    pick(id)
    config({ replies: true })
    const task = send({ text: 'Hey team' })
    await vi.advanceTimersByTimeAsync(400)
    await task
    await vi.advanceTimersByTimeAsync(1800)
    await load()
    const messages = timeline.getState()!
    expect(messages.map((m) => m.author)).toEqual(['alex', 'maya'])
    expect(new Set([id, ...messages.map((m) => m.id)]).size).toBe(3)
  } finally {
    vi.stubGlobal('crypto', webcrypto)
  }
})

it('simulates a single reply to a burst, removing the typing indicator', async () => {
  pick('leo')
  config({ replies: true })
  const count = timeline.getState()!.length
  History.clear()
  const tasks = [send({ text: 'Hey Leo' }), send({ text: 'Hello again' })]
  await vi.advanceTimersByTimeAsync(400)
  await Promise.all(tasks)
  expect(typingName.getState()).toBe('Leo')
  await vi.advanceTimersByTimeAsync(1800)
  await load()
  expect(typingName.getState()).toBeNull()
  expect(timeline.getState()).toHaveLength(count + 3)
  expect(timeline.getState()!.at(-1)!.author).toBe('leo')
  const replies = History.events.filter(
    (event) => event.cause.key === 'incomingMessage'
  )
  expect(replies.filter((event) => event.origin === 'push')).toHaveLength(1)
  expect(replies[0].cause).toMatchObject({
    type: 'push',
    key: 'incomingMessage'
  })
  expect(replies.every((event) => event.cause === replies[0].cause)).toBe(true)
  expect(replies).toContainEqual(
    expect.objectContaining({ origin: 'derived', entity: { key: 'timeline' } })
  )
})

it('serializes concurrent tab writes without duplicating a direct conversation', async () => {
  const write = (text: string) =>
    edit(({ chats }) => {
      const chat = newChat(chats, 'sam', ['ira'], '')
      chat.messages.push({ id: text, author: 'sam', text, at: Date.now() })
    })
  await Promise.all([write('one'), write('two')])
  const chats = (await load()).chats.filter(
    (chat) =>
      !chat.title &&
      chat.members.includes('ira') &&
      chat.members.includes('sam')
  )
  expect(chats).toHaveLength(1)
  expect(chats[0].messages.map((m) => m.text)).toEqual(['one', 'two'])
})

it('shares frozen messages across projections while older frames keep their own data', async () => {
  const stop = History.subscribe(() => {})
  try {
    const prior = activeChat.getState()!
    const old = prior.messages[2]
    const saved = structuredClone(old)
    const change = reactToMessage.getFn()
    await change('weekend', old.id, '⭐')
    const frame = History.events.at(-1)!
    const chat = activeChat.getState()!
    const current = chat.messages[2]
    expect(workspace.getState()!.chats.find((c) => c.id === 'weekend')).toBe(
      chat
    )
    expect(
      inbox.getState()!.find((row) => row.chat.id === 'weekend')?.chat
    ).toBe(chat)
    expect(timeline.getState()![2]).toBe(current)
    expect(Object.isFrozen(current)).toBe(true)
    expect(Object.isFrozen(current.reactions!['⭐'])).toBe(true)
    expect(old).toEqual(saved)
    await change('weekend', old.id, '⭐')
    expect(frame.snapshot.activeChat.value).toBe(chat)
    expect(current.reactions!['⭐']).toEqual(['alex'])
    expect(activeChat.getState()!.messages[2].reactions!['⭐']).toEqual([])
  } finally {
    stop()
  }
})

it('distinguishes equal reloads, middle edits and replacements at the same length', async () => {
  // A storage transaction in another tab is visible on the next read.
  const reload = () => markRead.getFn()('weekend', 0)
  const original = timeline.getState()!
  const room = activeChat.getState()
  const list = inbox.getState()
  await reload()
  expect(activeChat.getState()).toBe(room)
  expect(timeline.getState()).toBe(original)
  expect(inbox.getState()).toBe(list)

  await edit(({ chats }) => {
    chats[0].messages[1].text = 'Edited in another tab'
  })
  await reload()
  expect(original[1].text).not.toBe('Edited in another tab')
  expect(timeline.getState()![1].text).toBe('Edited in another tab')
  expect(
    inbox.getState()!.find(({ chat }) => chat.id === 'weekend')!.chat
  ).toBe(activeChat.getState())

  await edit(({ chats }) => {
    chats[0].messages.at(-1)!.id = 'replacement'
  })
  await reload()
  expect(timeline.getState()).toHaveLength(original.length)
  expect(timeline.getState()!.at(-1)!.id).toBe('replacement')
  expect(original.at(-1)!.id).not.toBe('replacement')
})
