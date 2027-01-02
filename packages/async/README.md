# @daags/async

Optional helpers for applications using `@daags/core`. They use the same entities, subscriptions and history as the rest of the app. Core and the rendering adapters work independently of this package. From a workspace checkout, run `pnpm --filter @daags/async... build` to build both packages.

| When new work arrives                | Helper           | What happens                                                                             |
| ------------------------------------ | ---------------- | ---------------------------------------------------------------------------------------- |
| A search or account changes          | `resource`       | Abort the previous read and ignore its eventual outcome.                                 |
| A scroll edge comes into view        | `createPager`    | Load one cursor and keep previously loaded pages available.                              |
| An edit or undo occurs during a save | `createAutosave` | Finish the write and recompute the next patch from the latest draft and acknowledgement. |
| A server delivers an update          | `connectPush`    | Apply a push to a writable root while it has readers.                                    |

## Dependent reads

```ts
import { State } from '@daags/core'
import { resource } from '@daags/async'

const account = new State<string | null>('account', null)
const projects = resource('projects', [account], ([user], signal) => {
  const id = user.getState()
  return id ? fetchProjects(id, signal) : null
})

const stop = projects.subscribe(({ value, status }) => render(value, status))
account.set('mira')
account.set('owen')
stop()
```

A resource is a normal `Entity`. It waits for its parents and can return synchronously to skip a request. Pass the signal to your transport. Changing inputs, calling `refresh()`, a parent becoming blocked or losing the last mount cancels pending work. An uncooperative transport may still finish. Core prevents stale commits.

Pending and failed resources expose `null` by default. Use `{ keepPrevious: true }` to retain the last value for a background refresh where showing it is appropriate. Regular entities retain the previous value by default. The [calendar](../../examples/calendar-app/src/entities.ts) passes the signal through to `fetch`.

Resources support the same [optional comparison](../../README.md#skipping-deep-comparisons) as an entity. For an async refresh, `equals` can compare a response with a retained result when `keepPrevious` is true. A cleared result always accepts the next non-null response.

## Cursor pagination

```ts
import { createPager } from '@daags/async'

type Page = { ids: number[]; before?: number; after?: number }
const feed = createPager('archive', {
  initial: 0,
  load: (cursor, signal): Promise<Page> => fetchPage(cursor, signal),
  previous: (page) => page.before,
  next: (page) => page.after
})

const off = feed.state.subscribe(({ value }) => {
  if (value) renderPages(value.pages, value.status, value.error)
})
await feed.load()
await feed.load('previous')
off()
feed.reset()
```

The window lives in `feed.state`. Its value has `pages`, `status`, `error`, `hasNext` and `hasPrevious`. Use `value.status` for loading or failure. The containing entity stays readable through both. Cursors end at `undefined`, so `0` and empty strings work. Start with `load()`, then use `load('next')` or `load('previous')`. Each resolves to `true` only when it added a page. Overlapping calls are ignored. Repeat the same direction to retry a failed request.

`reset(newInitial?)` clears the window and aborts the active load. Call it when changing scope or disposing a pager. Pages persist across view unmounts until reset. Each incoming page must be structured-cloneable. Treat loaded pages as read-only. Row identity, overlap, scroll anchoring and any page eviction policy belong to the application. Use a separate root for live revisions and merge them in a derived entity so a late page cannot overwrite a push.

## Autosave with undo

```ts
import { State } from '@daags/core'
import { createAutosave } from '@daags/async'

const doc = new State('document', {
  draft: 'A',
  base: 'A',
  revision: 7,
  failed: false
})
const saves = createAutosave('saveDocument', doc, {
  delayMs: 500,
  prepare: (s) =>
    s.draft === s.base
      ? undefined
      : {
          text: s.draft,
          ifVersion: s.revision
        },
  save: (write): Promise<number> => putIfCurrent(write),
  received: (s, revision, write) => ({
    ...s,
    base: write.text,
    revision,
    failed: false
  }),
  failed: (s) => ({ ...s, failed: true })
})

const stop = saves.start()
doc.update((s) => ({ ...s, draft: 'AB' }))
const saving = saves.saveNow()
doc.update((s) => ({ ...s, draft: 'A' })) // undo while awaiting the server
await saving
await saves.saveNow() // sends A against the newly acknowledged version
stop()
```

`start()` observes the root and debounces changes. Multiple callers share the timer. The last cleanup stops scheduling. It leaves an in-flight write alone so its acknowledgement can update the input even after unmount. `saveNow()` attempts one immediate write, including when automatic saving is stopped. It resolves to `false` when busy, skipped or rejected, and `true` when the transport resolves and the reply is applied.

`prepare` should return `undefined` when clean or blocked. Derive patches there so each uses the latest acknowledged revision. The optional `started(state, write)`, `received(state, reply, write)` and `failed(state, error, write)` reducers operate on the current input. A rejection pauses automatic attempts until another change or manual save. The app decides how to handle conflicts. For example, keep a conflicting revision in state and skip further saves until the user accepts it or rebases the draft. Use a separate queue per document.

## Push subscriptions

```ts
import { State } from '@daags/core'
import { connectPush } from '@daags/async'

const unread = new State('unread', 0)
const dispose = connectPush(
  'inbox',
  unread,
  (send: (n: number) => void) => {
    const source = new EventSource('/api/unread')
    source.onmessage = (e) => send(Number(e.data))
    return () => source.close()
  },
  (count, delta) => count + delta
)

const off = unread.subscribe(({ value }) => renderBadge(value))
off() // closes the source when the last reader leaves
dispose() // removes the binding permanently
```

Direct and indirect mounts share one connection. Late deliveries from closed connections are ignored. Each accepted delivery runs through `History.push`. The transport and reducer own reconnect cursors, validation and duplicate handling.

Use stable, unique node keys and declare models once. Commands and subscriptions act on live state. A replay view only changes what its readers see. Keep writes and external effects out of read-only previews. History can contain node values, operation errors and mutation arguments.
