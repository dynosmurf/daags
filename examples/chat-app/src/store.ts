import { createStore, get } from 'idb-keyval'
import { seed, type Workspace } from './model'

// One small workspace per origin. The transaction reads the latest state, so
// simultaneous writes from two tabs cannot overwrite one another's messages.
const key = 'workspace-v1'
let connection: ReturnType<typeof createStore> | undefined

function store() {
  return (connection ??= createStore('daags-chat', 'relay'))
}

export async function edit(change: (data: Workspace) => void) {
  return store()(
    'readwrite',
    (table) =>
      new Promise<Workspace>((resolve, reject) => {
        // The initial read can fail too. Watch the entire transaction and
        // publish its result only after the write has committed.
        const tx = table.transaction
        let next: Workspace
        tx.onabort = tx.onerror = () =>
          reject(tx.error ?? new Error('Chat transaction failed'))
        tx.oncomplete = () => resolve(next)

        const request = table.get(key)
        request.onsuccess = () => {
          try {
            next = request.result ?? seed()
            change(next)
            next.version++
            table.put(next, key)
          } catch (error) {
            reject(error)
            tx.abort()
          }
        }
      })
  )
}

export async function load() {
  const db = store()
  try {
    return (await get<Workspace>(key, db)) ?? edit(() => {})
  } catch (error) {
    // createStore caches the open promise, including a failed first attempt.
    if (connection === db) {
      connection = undefined
    }
    throw error
  }
}
