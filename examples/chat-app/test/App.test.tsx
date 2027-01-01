// @vitest-environment happy-dom
import { webcrypto } from 'node:crypto'
import { IDBFactory, IDBObjectStore, IDBOpenDBRequest } from 'fake-indexeddb'
import {
  cleanup,
  fireEvent,
  render,
  screen,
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
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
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
