// @vitest-environment happy-dom
import { webcrypto } from 'node:crypto'
import { IDBFactory, IDBObjectStore, IDBOpenDBRequest } from 'fake-indexeddb'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import type { Window } from 'happy-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const dom = (window as unknown as Window).happyDOM
const button = (name: string) => screen.getByRole('button', { name })
const composer = () => screen.getByRole('textbox', { name: 'Message' })

beforeEach(() => {
  // Each test opens a fresh browser database and graph.
  vi.resetModules()
  dom.setURL('http://localhost/chat/')
  vi.spyOn(history, 'pushState').mockImplementation((_, __, url) =>
    dom.setURL(String(url))
  )
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('indexedDB', new IDBFactory())
})

afterEach(() => {
  cleanup()
  vi.doUnmock('@daags/visualizer')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('closes dialogs on history traversal even when the default room stays mounted', async () => {
  const { App } = await import('../src/App')
  render(<App />)
  const chats = within(await screen.findByRole('navigation', { name: 'Chats' }))
  fireEvent.click(chats.getByText('Weekend Crew'))
  const details = button('Chat details')
  details.focus()
  fireEvent.click(details)
  fireEvent.click(button('Close'))
  expect(document.activeElement).toBe(details)

  function traverse(search: string) {
    act(() => {
      dom.setURL('http://localhost/chat/' + search)
      window.dispatchEvent(new Event('popstate'))
    })
    expect(document.querySelector('dialog[open]')).toBeNull()
  }
  fireEvent.click(details)
  expect(screen.getByRole('dialog')).toBeTruthy()
  traverse('')
  fireEvent.click(screen.getByRole('button', { name: /Demo settings/ }))
  expect(screen.getByRole('dialog')).toBeTruthy()
  traverse('?room=weekend')
})

it('keeps the draft and restores focus if the graph download fails', async () => {
  vi.doMock('@daags/visualizer', () => {
    throw new Error('Offline')
  })
  const { App } = await import('../src/App')
  render(<App />)
  await screen.findByRole('log')
  fireEvent.change(composer(), { target: { value: 'Unsent' } })
  fireEvent.click(button('State graph'))
  expect((await screen.findByRole('alert')).textContent).toContain(
    'state graph'
  )
  fireEvent.keyDown(button('Close graph'), { key: 'Escape' })
  expect(screen.getByDisplayValue('Unsent')).toBe(composer())
  expect(document.activeElement).toBe(button('State graph'))
})

it('waits for the latest delivered message to scroll into view before marking it read', async () => {
  const { App } = await import('../src/App')
  const { load } = await import('../src/store')
  render(<App />)
  const chats = within(await screen.findByRole('navigation', { name: 'Chats' }))
  fireEvent.click(chats.getByText('Nina Patel'))
  const log = screen.getByRole('log')
  const last = within(log).getAllByRole('article').at(-1)!
  // happy-dom has no layout. Supply a viewport and a row below it.
  Object.defineProperty(log, 'clientHeight', { value: 200 })
  vi.spyOn(log, 'getBoundingClientRect').mockReturnValue({
    top: 0,
    bottom: 200
  } as DOMRect)
  const position = vi.spyOn(last, 'getBoundingClientRect')
  position.mockReturnValue({ bottom: 400 } as DOMRect)
  fireEvent.scroll(log)
  const saved = await load()
  expect(saved.chats.find((chat) => chat.id === 'nina')?.read.alex).toBe(1)
  position.mockReturnValue({ bottom: 198 } as DOMRect)
  fireEvent.scroll(log)
  await waitFor(() => expect(chats.queryByLabelText('2 unread')).toBeNull())
  expect(
    (await load()).chats.find((chat) => chat.id === 'nina')?.read.alex
  ).toBe(3)
})

it('remeasures a draft when the hidden composer becomes visible', async () => {
  let resize: () => void
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private notify: () => void) {}
      observe(element: Element) {
        if (element.tagName === 'TEXTAREA') {
          resize = this.notify
        }
      }
      disconnect() {}
    }
  )
  const { App } = await import('../src/App')
  render(<App />)
  await screen.findByRole('log')
  const field = composer()
  fireEvent.change(field, { target: { value: 'Two\nlines' } })
  Object.defineProperties(field, {
    clientWidth: { value: 200 },
    scrollHeight: { value: 62 }
  })
  resize!()
  await waitFor(() => expect(field.style.height).toBe('62px'))
})

it('keeps following new arrivals after jumping to a bookmark already at the bottom', async () => {
  const { App } = await import('../src/App')
  const { edit } = await import('../src/store')
  render(<App />)
  const log = await screen.findByRole('log')
  const last = within(log).getAllByRole('article').at(-1)!
  let height = 500
  Object.defineProperties(log, {
    clientHeight: { value: 200 },
    scrollHeight: { get: () => height }
  })
  log.scrollTop = 300
  last.scrollIntoView = vi.fn()
  fireEvent.click(within(last).getByRole('button', { name: 'Message actions' }))
  fireEvent.click(button('Save message'))
  fireEvent.click(button('Saved'))
  const saved = within(screen.getByRole('navigation'))
  fireEvent.click(await saved.findByText('Can’t wait for Saturday!'))
  expect(last.scrollIntoView).toHaveBeenCalled()
  // No scroll event fires when scrollIntoView leaves the log in place.
  await edit(({ chats }) => {
    chats[0].messages.push({
      id: 'next',
      text: 'New arrival',
      author: 'maya',
      at: Date.now()
    })
  })
  height += 100
  window.dispatchEvent(new Event('focus'))
  await within(log).findByText('New arrival')
  expect(log.scrollTop).toBeGreaterThan(300)
})

it('selects the remaining search result after discarding the last match', async () => {
  const { App } = await import('../src/App')
  const { configure } = await import('../src/state')
  render(<App />)
  const log = within(await screen.findByRole('log'))
  configure.getFn()({ failNext: true })
  fireEvent.change(composer(), { target: { value: 'More artwork' } })
  fireEvent.click(button('Send message'))
  await log.findByText('Discard')
  for (const row of log.getAllByRole('article')) {
    row.scrollIntoView = vi.fn()
  }
  fireEvent.click(button('Search messages'))
  fireEvent.change(screen.getByLabelText('Find in conversation'), {
    target: { value: 'artwork' }
  })
  fireEvent.click(button('Next match'))
  expect(screen.getByText('2 of 2')).toBeTruthy()
  fireEvent.click(button('Discard'))
  expect(screen.getByText('1 of 1')).toBeTruthy()
  expect(document.querySelector('.found')?.textContent).toContain(
    'camping trip'
  )
})

function abortNextWrite() {
  const get = IDBObjectStore.prototype.get
  const spy = vi.spyOn(IDBObjectStore.prototype, 'get')
  spy.mockImplementation(function (this: IDBObjectStore, key) {
    const request = get.call(this, key)
    if (this.transaction.mode === 'readwrite') {
      spy.mockRestore()
      this.transaction.abort()
    }
    return request
  })
}

it('can retry if the initial read in the seed transaction aborts', async () => {
  abortNextWrite()
  const { App } = await import('../src/App')
  render(<App />)
  await screen.findByRole('alert')
  fireEvent.click(button('Retry'))
  await screen.findByRole('region', { name: 'Weekend Crew' })
})

it('offers retry or discard when a send transaction aborts before reading', async () => {
  const { App } = await import('../src/App')
  render(<App />)
  const log = within(await screen.findByRole('log'))
  abortNextWrite()
  fireEvent.change(composer(), { target: { value: 'Interrupted send' } })
  fireEvent.click(button('Send message'))
  await log.findByText('Retry')
  fireEvent.click(button('Discard'))
  expect(log.queryByText('Interrupted send')).toBeNull()
})

it('allows retry after the browser rejects the first storage request', async () => {
  vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
    const request = Object.assign(new IDBOpenDBRequest(), {
      readyState: 'done',
      error: new DOMException('Storage unavailable')
    })
    queueMicrotask(() => request.onerror?.(new Event('error')))
    return request
  })
  const { App } = await import('../src/App')
  render(<App />)
  await screen.findByRole('alert')
  fireEvent.click(button('Retry'))
  await screen.findByRole('region', { name: 'Weekend Crew' })
  expect(indexedDB.open).toHaveBeenCalledTimes(2)
})

it('preserves drafts across navigation and lets the user retry a failed send', async () => {
  const { App } = await import('../src/App')
  render(<App />)
  const chats = within(await screen.findByRole('navigation', { name: 'Chats' }))
  fireEvent.change(composer(), { target: { value: 'Pack the tent' } })
  fireEvent.click(chats.getByText('Nina Patel'))
  expect(window.location.search).toBe('?room=nina')
  expect((composer() as HTMLTextAreaElement).value).toBe('')
  fireEvent.click(chats.getByText('Weekend Crew'))
  expect(screen.getByDisplayValue('Pack the tent')).toBe(composer())

  fireEvent.click(screen.getByRole('button', { name: /Demo settings/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Simulated replies/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Fail the next send/ }))
  fireEvent.click(button('Done'))
  fireEvent.keyDown(composer(), { key: 'Enter' })
  const log = within(screen.getByRole('log'))
  expect(log.getByText('Pack the tent')).toBeTruthy()
  expect((composer() as HTMLTextAreaElement).value).toBe('')
  fireEvent.click(await log.findByText('Retry'))
  await chats.findByText('You: Pack the tent')
  expect(log.getAllByText('Pack the tent')).toHaveLength(1)
  const { load } = await import('../src/store')
  const saved = (await load()).chats.find((chat) => chat.id === 'weekend')
  expect(saved?.messages.at(-1)?.text).toBe('Pack the tent')
})

it('rewinds only the displayed room and keeps the live draft and read markers intact', async () => {
  // Load the real inspector before timing DOM queries on a cold test worker.
  await import('@daags/visualizer')
  const { App } = await import('../src/App')
  const { History } = await import('@daags/core')
  const { load } = await import('../src/store')
  render(<App />)
  const chats = within(await screen.findByRole('navigation', { name: 'Chats' }))
  fireEvent.click(chats.getByText('Nina Patel'))
  const draft = composer()
  fireEvent.change(draft, { target: { value: 'Later today' } })
  fireEvent.click(button('State graph'))
  fireEvent.click(await screen.findByRole('button', { name: 'Replay app' }))
  const count = History.events.length
  const url = location.href
  const before = await load()
  fireEvent.click(button('mutation chooseChat'))
  const preview = document.querySelector('[data-daags-replay]')!
  expect(preview.querySelector('.thread-top strong')?.textContent).toBe(
    'Weekend Crew'
  )
  expect(preview.querySelector('textarea')).toBeNull()
  const thread = () => preview.querySelector('.message-log')!.textContent
  expect(thread()).toContain('Can’t wait for Saturday!')
  const slider = screen.getByRole<HTMLInputElement>('slider', {
    name: 'History position'
  })
  const end = Number(slider.max)
  const next = button('Next frame')
  for (let i = Number(slider.value); i < end; i++) {
    fireEvent.click(next)
    if (
      preview.querySelector('.thread-top strong')?.textContent === 'Nina Patel'
    ) {
      expect(thread()).toContain('Wait until you see the sunset shots')
      expect(thread()).not.toContain('Can’t wait for Saturday!')
    }
  }
  expect(slider.value).toBe(slider.max)
  expect(preview.querySelector('.thread-top strong')?.textContent).toBe(
    'Nina Patel'
  )
  const log = preview.querySelector('.message-log')!
  const last = preview.querySelectorAll('article')[2]
  Object.defineProperty(log, 'clientHeight', { value: 200 })
  vi.spyOn(log, 'getBoundingClientRect').mockReturnValue({
    top: 0,
    bottom: 200
  } as DOMRect)
  vi.spyOn(last, 'getBoundingClientRect').mockReturnValue({
    bottom: 198
  } as DOMRect)
  fireEvent.scroll(log)
  expect((await load()).version).toBe(before.version)
  expect(History.events).toHaveLength(count)
  expect(location.href).toBe(url)
  fireEvent.click(button('Close graph'))
  expect(document.querySelector('[data-daags-replay]')).toBeNull()
  expect(screen.getByDisplayValue('Later today')).toBe(draft)
  expect(document.activeElement).toBe(button('State graph'))
})
