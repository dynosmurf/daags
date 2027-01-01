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
