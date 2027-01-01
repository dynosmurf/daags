import { createStore, get, update } from 'idb-keyval'
import { seed, type Workspace } from './model'

// One small workspace per origin. The transaction reads the latest state, so
// simultaneous writes from two tabs cannot overwrite one another's messages.
const key = 'workspace-v1'
let connection: ReturnType<typeof createStore> | undefined

function store() {
  return (connection ??= createStore('daags-chat', 'relay'))
}

export async function edit(change: (data: Workspace) => void) {
  let next!: Workspace
  await update<Workspace>(
    key,
    (data = seed()) => {
      change(data)
      data.version++
      next = data
      return data
    },
    store()
  )
  return next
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
