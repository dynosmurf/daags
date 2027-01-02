import { afterEach, vi } from 'vitest'
import { Entity, History, Mutation } from '@daags/core'

afterEach(() => {
  vi.useRealTimers()
  Entity.registered = Object.create(null)
  Mutation.registered = []
  History.clear()
})

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
