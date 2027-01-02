import { Entity, type EntityDeps, type EntityOptions } from '@daags/core'

/** A dependent read. The last active reader owns the lifetime of the request. */
export function resource<T, K extends string, const D extends EntityDeps>(
  key: K,
  parents: D,
  read: (parents: D, signal: AbortSignal) => T | Promise<T>,
  options?: Pick<EntityOptions<T>, 'keepPrevious' | 'immutable' | 'equals'>
) {
  let controller: AbortController | undefined
  return new Entity<T, K, D>(
    key,
    parents,
    (inputs) => {
      const request = new AbortController()
      const result = read(inputs, request.signal)
      if (typeof (result as Promise<T> | null)?.then !== 'function') {
        return result
      }
      controller = request
      const promise = Promise.resolve(result)
      // The graph retains the entity between mounts. Release any signal
      // listeners captured by a completed request, even on rejection.
      const release = () => {
        if (controller === request) {
          controller = undefined
        }
      }
      promise.then(release, release)
      return promise
    },
    {
      keepPrevious: options?.keepPrevious ?? false,
      immutable: options?.immutable,
      equals: options?.equals,
      onCancel() {
        const pending = controller
        controller = undefined
        pending?.abort()
      }
    }
  )
}
