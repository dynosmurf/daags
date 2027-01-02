import {
  computed,
  getCurrentScope,
  onScopeDispose,
  shallowReadonly,
  shallowRef,
  type ShallowRef
} from 'vue'
import type { Entity, Readable } from '@daags/core'

/** Follow a DAAGS entity or a shared view for the lifetime of this Vue scope. */
export function useView<T>(source: Readable<T>): Readonly<ShallowRef<T>> {
  if (!getCurrentScope()) {
    throw new Error('Call useView inside setup() or an active Vue effect scope')
  }
  // DAAGS emits the current snapshot synchronously. Do not proxy its data.
  const current = shallowRef<T>()
  const stop = source.subscribe((value) => {
    current.value = value
  })
  onScopeDispose(stop)
  return shallowReadonly(current) as Readonly<ShallowRef<T>>
}

export function useEntityState<T>(entity: Entity<T, string>) {
  return useView(entity)
}

export function useEntity<T>(entity: Entity<T, string>) {
  const snapshot = useEntityState(entity)
  return computed(() => snapshot.value.value)
}
