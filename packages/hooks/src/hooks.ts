import { useSyncExternalStore, useCallback, useMemo, useRef } from 'react'
import type { Entity, Mutation } from '@daags/core'
import { recorded, useReplayFrame } from './replay'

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
    (notify: () => void) => {
      const release = () => {
        entity.cancelOnChange(notify)
        entity.unmount()
      }
      entity.onChange(notify, caller.current)
      try {
        entity.mount()
        return release
      } catch (error) {
        // React never receives a cleanup function when setup fails.
        release()
        throw error
      }
    },
    [entity]
  )
}

export function useEntity<T>(entity: Entity<T, string>) {
  const frame = useReplayFrame()
  const subscribe = useSubscription(entity)
  const read = () => (frame ? recorded(frame, entity).value : entity.getState())
  return useSyncExternalStore(frame ? noSubscription : subscribe, read, read)
}

export function useEntityState<T>(entity: Entity<T, string>) {
  const frame = useReplayFrame()
  const subscribe = useSubscription(entity)
  const read = () => (frame ? recorded(frame, entity) : entity.getSnapshot())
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
