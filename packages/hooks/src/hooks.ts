import { useSyncExternalStore, useCallback, useMemo, useRef } from 'react'
import { readSnapshot, type Entity, type Mutation } from '@daags/core'
import { useReplayFrame } from './replay'

const noSubscription = () => () => {}

export function useSubscription<T>(entity: Entity<T, string>) {
  // Best-effort inspector label, captured once per hook instead of on each render.
  const caller = useRef<string>()
  if (caller.current === undefined) {
    const stack = new Error().stack
    const frames = typeof stack === 'string' ? stack.split('\n', 4) : []
    const frame = frames[frames[0]?.startsWith('Error') ? 3 : 2]
    caller.current =
      frame?.trim().match(/^(?:at )?([\w$.]+)(?:\s|@)/)?.[1] ?? ''
  }
  return useCallback(
    (notify: () => void) => entity.subscribe(notify, caller.current),
    [entity]
  )
}

export function useEntity<T>(entity: Entity<T, string>) {
  const frame = useReplayFrame()
  const subscribe = useSubscription(entity)
  const read = () => readSnapshot(entity, frame).value
  return useSyncExternalStore(frame ? noSubscription : subscribe, read, read)
}

export function useEntityState<T>(entity: Entity<T, string>) {
  const frame = useReplayFrame()
  const subscribe = useSubscription(entity)
  const read = () => readSnapshot(entity, frame)
  return useSyncExternalStore(frame ? noSubscription : subscribe, read, read)
}

export function useMutation<
  T extends readonly Entity<unknown, string>[],
  P extends unknown[],
  M
>(mutation: Mutation<T, P, M, string>) {
  const replaying = !!useReplayFrame()
  return useMemo(() => {
    if (replaying) {
      return () => {
        throw new Error('Cannot run ' + mutation.key + ' in a read-only replay')
      }
    }
    return mutation.getFn()
  }, [mutation, replaying])
}
