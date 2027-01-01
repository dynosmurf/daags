# DAAGS

DAAGS (Directed Acyclic Async Graph State) connects named values in a dependency graph. Subscribing to an entity activates its parents. A derived value waits for pending inputs and updates when those inputs change. The last subscriber to leave releases that branch.

## Run the calendar and graph inspector

Use the Node version in `.nvmrc` and pnpm 10.2.0.

```sh
pnpm install --frozen-lockfile
pnpm --filter example-calendar-app dev
```

Open [the Personal calendar](http://localhost:5173/calendar/1) on the Vite server. Choose a day to create an event, or click the calendar name to switch calendars. Mirage keeps the example data in memory and resets it on reload.

Select a graph node to see its inputs and value. Choose a state event to inspect the graph at that point, then **follow latest** to return to the live view. Inspecting history leaves the calendar unchanged.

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
