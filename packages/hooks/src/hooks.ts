import { useSyncExternalStore, useCallback, useMemo } from 'react'
import type { Entity, Mutation } from '@daags/core'

function useSubscription<T>(entity: Entity<T, string>) {
  return useCallback(
    (notify: () => void) => {
      entity.onChange(notify)
      entity.mount()
      return () => {
        entity.cancelOnChange(notify)
        entity.unmount()
      }
    },
    [entity]
  )
}

export function useEntity<T>(entity: Entity<T, string>) {
  const read = () => entity.getState()
  return useSyncExternalStore(useSubscription(entity), read, read)
}

export function useEntityState<T>(entity: Entity<T, string>) {
  const read = () => entity.getSnapshot()
  return useSyncExternalStore(useSubscription(entity), read, read)
}

export function useMutation<
  T extends readonly Entity<unknown, string>[],
  P extends unknown[],
  M
>(mutation: Mutation<T, P, M, string>) {
  return useMemo(() => mutation.getFn(), [mutation])
}
