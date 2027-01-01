# DAAGS

DAAGS (Directed Acyclic Async Graph State) connects named values in a dependency graph. Subscribing to an entity activates its parents. A derived value waits for pending inputs and updates when those inputs change. The last subscriber to leave releases that branch.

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

## Read and update state

```tsx
import { Entity, Mutation } from '@daags/core'
import { useEntityState, useMutation } from '@daags/hooks'

let id = 1
const userId = new Entity('userId', [], () => id)
const name = new Entity('name', [userId], async ([user]) => {
  const response = await fetch(`/api/users/${user.getState()}`)
  if (!response.ok) {
    throw new Error('Could not load user')
  }
  return response.text()
})
const nextUser = new Mutation('nextUser', [userId], (deps) => {
  id++
  deps.userId.refresh()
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

The last check packs all three libraries and exercises CommonJS, ES modules, React rendering and TypeScript outside the workspace.
