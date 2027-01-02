import { History, type State } from '@daags/core'

/** Share one external subscription across all active readers of a state. */
export function connectPush<S, Event>(
  key: string,
  target: State<S>,
  connect: (receive: (event: Event) => void) => () => void,
  reduce: (current: S, event: Event) => S
) {
  type Session = { disconnect?: () => void }
  let active: Session | undefined
  let disposed = false

  function close() {
    const previous = active
    active = undefined
    previous?.disconnect?.()
  }

  function sync() {
    if (!target.isMounted()) {
      close()
    } else if (!disposed && !active) {
      // Reserve ownership before opening. Some sources synchronously deliver
      // their first event, and its observers may immediately release the view.
      const session: Session = {}
      active = session
      try {
        const disconnect = connect((event) => {
          if (active === session && target.isMounted()) {
            History.push(key, [target], () => {
              target.update((current) => reduce(current, event))
            })
          }
        })
        if (active === session) {
          session.disconnect = disconnect
        } else {
          disconnect()
        }
      } catch (error) {
        if (active === session) {
          active = undefined
        }
        throw error
      }
    }
  }

  function dispose() {
    disposed = true
    target.cancelOnMount(sync)
    close()
  }

  target.onMountChange(sync)
  try {
    sync()
    return dispose
  } catch (error) {
    dispose()
    throw error
  }
}
