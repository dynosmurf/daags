# DAAGS

DAAGS (Directed Acyclic Async Graph State) is a standalone state management library. A `State` holds an input, an `Entity` computes a value from its dependencies, and a `Mutation` groups writes into one named action. The same model runs in Node, plain HTML, React, Vue and Svelte.

## Start with the state

```ts
import { Entity, Mutation, State } from '@daags/core'

const quantity = new State('quantity', 2)
const subtotal = new Entity(
  'subtotal',
  [quantity],
  ([qty]) => qty.getState()! * 18
)
const add = new Mutation('add', [quantity], ({ quantity }) => {
  quantity.update((n) => n + 1)
})

const stop = subtotal.subscribe(({ value }) => console.log(value)) // 36
add.getFn()() // 54
stop()
quantity.get() // 3, even with no subscribers
```

- `set(next)` replaces an input. `update(fn)` and `get()` work with a copy of the latest input, including writes earlier in the same batch. Use synchronous, structured-cloneable data for writable roots. Keep promises in derived entities.
- `subscribe(run)` activates the branch, immediately delivers its snapshot and returns an idempotent cleanup function. Each snapshot contains `value`, `status` and `error`. Treat published snapshots as read-only.
- `getState()` reads the last published value. `getSnapshot()` also includes pending and error information. The last reader leaving clears those mounted snapshots. The input remains in memory until the model goes away. Persistence across reloads is up to the app.
- By default, an `Entity` copies object results on commit. Pass `{ immutable: true }` as its fourth argument only for values that will never change in place, including nested data. [Relay](examples/chat-app/src/state.ts) freezes each loaded workspace once and shares its messages across views. Mutating a shared result can corrupt old frames.
- A derived entity waits for pending parents, propagates errors and ignores superseded responses. Releasing the branch prevents late results from committing. The underlying network operation can still complete.
- Entity keys are unique within one loaded copy of core. Use one shared copy for the app and the inspector. The registry and history are global to that copy, so independent apps or concurrent server requests need isolation.

## Skipping deep comparisons

An `Entity` normally compares each result by value. If the app can decide cheaply, pass a synchronous, pure `equals(previous, next)` in the fourth argument. Return `true` to keep the previous value, `false` to publish the new one, or `undefined` to use the usual deep comparison.

```ts
const messages = new Entity(
  'messages',
  [room],
  ([chat]) => chat.getState()!.messages,
  {
    equals(previous, next) {
      if (previous.at(-1)?.id !== next.at(-1)?.id) return false
      // The same last message can hide edits or reactions further up the list.
      return undefined
    }
  }
)
```

Use `{ immutable: true, equals: Object.is }` when unchanged objects keep their identity and every edit creates a new object. A mistaken `true` hides changes from readers and history. The comparison runs only for two non-null values. Pending, error and recovery notifications still propagate. The `immutable` option controls copying independently of equality.

## Optional async helpers

Use [`@daags/async`](packages/async/README.md) for cancellable reads, cursor pagination, debounced writes and push subscriptions. The helpers use the same core graph and require no UI framework. The [calendar](examples/calendar-app/src/entities.ts) uses `resource` to abort superseded month requests. The cart works with core alone.

## Try the same cart in three views

Use the Node version in `.nvmrc` and pnpm 10.2.0. From the repository root, run

```sh
pnpm install --frozen-lockfile
pnpm --filter @daags/core build
pnpm --filter example-state-app headless
pnpm --filter example-state-app dev
```

Open the address printed by Vite. In Vue, add a bag. The HTML and Svelte views also update from $41 to $54 with one shared shipping quote. Select **Mutation** above **adjust**, click **Simulate push**, then press **Play**. **Back to live** shows four bags at $72. The service and push are simulated. **View code** shows the [model](examples/state-app/src/cart.ts) and each renderer. **Open graph** loads the optional React inspector.

| Consumer                                            | Read state                                                                                                        | Cleanup                                        |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| [Plain HTML](examples/state-app/vanilla.js) or Node | `entity.subscribe(run)` from `@daags/core`                                                                        | Call the returned function                     |
| [React](#read-and-update-state-in-react)            | `useEntity`, `useEntityState` and `useMutation` from `@daags/hooks`                                               | Hook unmount                                   |
| [Vue](examples/state-app/src/Cart.vue)              | `useEntity`, `useEntityState` or `useView` from `@daags/vue` return read-only refs                                | Component or effect scope disposal             |
| [Svelte](examples/state-app/src/Cart.svelte)        | `entityStore(entity)` for a value or `toStore(source, select?)` from `@daags/svelte` for a snapshot or projection | Svelte's `$store` syntax or manual unsubscribe |

For a minimal browser example, open `/vanilla.html` on the demo server. You can also serve the repository root as static files after building core and open [the plain HTML page](examples/state-app/vanilla.html). Its import map points to the native ES module build.

### Measure recording overhead

After building core, run `node tests/history.bench.mjs` for a 1,000-row workload with one derived value per row. Pass a previous `daags-core.es.js` path to run the same workload against that build. The benchmark reports median time per edit across 25 batches after five warmups. Timing depends on the machine and runtime.

Recording shares unchanged blocks of node metadata between frames. `readSnapshot(entity, frame)` looks up one node directly. Accessing `frame.snapshot` or serializing the frame builds its full key index once. Keeping a frame after it expires still retains its captured values.

### Share a view and replay snapshots

`createView({ quantity, subtotal })` from `@daags/core` shares one subscription per distinct entity. `view.subscribe(({ nodes, frame }) => ...)` receives consistent live snapshots after a batch. Pass `view.select` as the inspector's `onReplayFrame`. Selecting a historical frame changes what subscribers see. `view.select(null)` resumes live reads. A preview created directly on a frame starts no live requests.

Use `view.run(add)` to reject edits during replay. Live pushes can still arrive. Direct calls to `set`, `update`, mutation functions and external effects bypass the view guard. See the [cart binding](examples/state-app/src/presentation.ts) and [development replay guide](#replay-the-app-in-development).

## Run the calendar and graph inspector

Use the Node version in `.nvmrc` and pnpm 10.2.0.

```sh
pnpm install --frozen-lockfile
pnpm --filter example-calendar-app dev
```

Open [the Personal calendar](http://localhost:5173/calendar/1) on the Vite server. Choose a day to create an event, or click the calendar name to switch calendars. Mirage keeps the example data in memory and resets it on reload.

Click **Next** to move forward a month. In the graph inspector, play the **setActiveMonth** group to watch the URL change, the month update and the event list load. [Replay controls](#replay-graph-history) work in both demos.

[Hosted calendar example](https://daags-calendar-example.netlify.app/calendar/1)

## Run the chat demo

Relay is a browser-local chat app. If the calendar server is already running, open [Relay at /chat/](http://localhost:5173/chat/). To run chat on its own, use the URL printed by Vite after running these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm --filter example-chat-app dev
```

- Send a message in **Weekend Crew** and wait for a simulated reply. Press **Enter** to send or **Shift+Enter** for a new line. The message menu lets you react, reply or save a message.
- In **Demo settings**, enable **Fail the next send**. Open **Weekend Crew**, send a message and choose **Retry**. Once it arrives, open **State graph** and select `outbox`. Choose an earlier `change outbox` event to inspect the pending or failed message, then **follow latest** to see the cleared queue. The graph records events even while the panel is closed.
- To try both sides, open the same URL in two tabs of the same browser profile. In **Demo settings**, turn off **Simulated replies** in both tabs and choose **Maya Chen** in one. Open **Weekend Crew** in both tabs.

In [the chat graph](examples/chat-app/src/state.ts), `workspace` loads from IndexedDB. Together with `viewer` and `roomId`, it determines the inbox and active conversation. The `timeline` entity combines delivered messages with the current user's pending and failed sends.

Messages and photos stay in this browser for this origin. Tabs notify one another of changes using BroadcastChannel. Drafts and unsent messages last until reload. Profiles are for demonstration only. Anyone with access to this browser can switch profiles and inspect the local data.

## Replay graph history

In Relay, send a message and open **State graph**. Press the play icon beside **sendMessage** in **History**, or select any frame and press **Play**. Replay reads recorded snapshots. It never sends a message, repeats a request or changes the live app.

- **Mutation** and **Direct** (blue) identify actions and explicit changes to a node. **Derived** (purple) marks updates that propagate through dependencies. The graph highlights a mutation's inputs, then the affected nodes and paths.
- **Request** (orange) starts an async attempt. Its **Response** (green) or **Error** (red) shows the same request number and the elapsed milliseconds. Click **Go to response**, **Go to error** or **Go to request** in the details panel to jump between them. A node waiting on its inputs gets a pending indicator without a new request number.
- **Push** (yellow) starts a separate group for an incoming update. In Relay, compare the `deliver` response with the later `typing` and `incomingMessage` pushes. Changes received from another tab appear as `otherTab`.
- Expand or collapse each action with its chevron. Toggle **Group by cause** to see a flat list. The newest frames appear first. Replay always runs in chronological order, including when actions overlap.
- Pause, step in either direction, drag the slider or focus it and use the arrow keys. The default is one frame per second. Toggle **Real time** for the original gaps between events, including idle periods. The speed setting scales either mode. **Play** at the end restarts from the oldest retained frame. Replay stops at the latest frame available when you started.
- Select a node to pin its details, then compare **Before** and **After** when its value changes. **Unpin** follows the event again. Use **+** to zoom in and the percentage to fit the graph.
- Click **Live** to freeze the current frame or **Follow Latest** to resume following new events. If your frame expires, the viewer returns to live state.

## Replay the app in development

In either demo, turn on **Replay app** in the inspector. In Relay, select **mutation sendMessage** and press **Play**. The conversation rewinds to just before the send, then shows the pending message, delivery and simulated reply alongside the graph. Pause or step through individual frames. **Follow Latest** returns to the live app, including any unsent draft and messages that arrived during replay. Turn off **Replay app** to keep inspecting the graph alone.

To add the middleware to a React development entry point, pass the inspector’s selected frame to `ReplayBoundary`. Keep the inspector outside the boundary so it stays interactive.

```tsx
import { useState } from 'react'
import type { HistoryEvent } from '@daags/core'
import { ReplayBoundary } from '@daags/hooks'
import { WithVisualization } from '@daags/visualizer'
import App from './App'

function DevApp() {
  const [frame, setFrame] = useState<HistoryEvent | null>(null)
  return (
    <WithVisualization
      onReplayFrame={setFrame}
      mainContent={
        <ReplayBoundary frame={frame}>
          <App />
        </ReplayBoundary>
      }
    />
  )
}
```

- A standalone `StateGraph` also accepts `onReplayFrame`. The control appears only when you supply this prop and starts off. The inspector reports `null` when returning to live, closing the inspector or losing the selected frame from history.
- The live app stays mounted. A separate, read-only copy renders the selected snapshot. In that copy, `useEntity` and `useEntityState` read recorded values without mounting entities or starting requests. Missing nodes have a null value and idle status. Calling a function obtained from `useMutation` throws.
- Only DAAGS state rewinds. Local React state, URLs, browser storage and servers stay live. The copy runs React effects, so keep connections outside the boundary and guard external work with `useReplayFrame()` (non-null inside the preview). Direct entity calls, network requests and storage writes bypass the hooks. For a view with its own side effects, pass a dedicated `preview` element as in [Relay](examples/chat-app/src/App.tsx).

## Read and update state in React

```tsx
import { Entity, Mutation, State } from '@daags/core'
import { useEntityState, useMutation } from '@daags/hooks'

const userId = new State('userId', 1)
const name = new Entity('name', [userId], async ([user]) => {
  const response = await fetch(`/api/users/${user.getState()}`)
  if (!response.ok) {
    throw new Error('Could not load user')
  }
  return response.text()
})
const nextUser = new Mutation('nextUser', [userId], ({ userId }) => {
  userId.update((id) => id + 1)
})

function User() {
  const { value, status } = useEntityState(name)
  const next = useMutation(nextUser)
  if (status === 'error') {
    return <button onClick={() => name.refresh()}>Retry</button>
  }
  return (
    <button onClick={() => next()}>
      {status === 'pending' ? 'Loading…' : value}
    </button>
  )
}
```

Use `useEntity(entity)` when only the value matters. Treat returned values as read-only. Synchronous changes in a mutation run together. Use `Entity.batch(fn)` to group other synchronous updates.

`History` keeps the latest 100 events by default and captures graph snapshots while the inspector is subscribed. Set `History.limit = 0` to disable recording or call `History.clear()` to drop the current history.

## Trace requests and incoming updates

Each history event includes its `origin`, a `cause` with an action ID, type and key, and a `derived` flag. A promise returned by an entity calculation automatically gets a `request.id` and `request.startedAt`. Its accepted result or failure carries the same ID and `durationMs`. Restarting a computation gives it a fresh ID. DAAGS ignores obsolete results, so a superseded request can have no recorded outcome.

For async work inside a mutation, wrap the operation in `History.request`. Resolve on success and throw on failure, including unsuccessful HTTP statuses. Use `History.bindCause` before the first `await` to group later refreshes with the original mutation.

```ts
const save = new Mutation('save', [items], async ({ items }) => {
  const refresh = History.bindCause(() => items.refresh())
  await History.request('saveItems', [items], () => saveItems())
  refresh()
})

// Inside a WebSocket, SSE or BroadcastChannel handler
channel.onmessage = ({ data }) => {
  History.push('itemsChanged', [items], () => {
    applyUpdate(data)
    items.refresh()
  })
}
```

These helpers record `operation` frames with a name and target keys. Each push starts a new cause for its synchronous updates. The recorder does not intercept network traffic or save request and response bodies. An explicit request failure can include up to 256 characters of its error message. As with node values and mutation arguments, keep sensitive data out of the inspector.

## Verify changes

```sh
pnpm exec prettier --check .
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:packages
```

The last check packs all six libraries and exercises CommonJS, ES modules, React rendering, shared Vue and Svelte subscriptions, and TypeScript outside the workspace.
