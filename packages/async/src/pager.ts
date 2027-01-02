import { Entity, History, Mutation } from '@daags/core'

type Direction = 'next' | 'previous'

export interface PageWindow<P> {
  readonly pages: readonly P[]
  readonly status: 'idle' | 'pending' | 'error'
  readonly error: unknown
  readonly hasPrevious: boolean
  readonly hasNext: boolean
}

export interface PagerOptions<C, P> {
  initial: C
  load: (cursor: C, signal: AbortSignal) => Promise<P>
  next: (page: P) => C | undefined
  previous?: (page: P) => C | undefined
}

/** One cursor request at a time. A reset invalidates even a non-cooperative load. */
export function createPager<K extends string, C, P>(
  key: K,
  options: PagerOptions<C, P>
) {
  let before: C | undefined
  let after: C | undefined = options.initial
  let active: AbortController | undefined
  let current: PageWindow<P> = snapshot([])

  function snapshot(
    pages: readonly P[],
    status: PageWindow<P>['status'] = 'idle',
    error: unknown = null
  ): PageWindow<P> {
    return {
      pages,
      status,
      error,
      hasPrevious: before !== undefined,
      hasNext: after !== undefined
    }
  }

  // Each incoming page is detached once. Pending/error transitions and older
  // frames can then share the previously loaded pages.
  const state = new Entity(key, [], () => current, { immutable: true })
  function publish(next: PageWindow<P>) {
    current = next
    state.refresh()
  }

  const load = new Mutation(
    key + '.load',
    [state],
    async (_, direction: Direction = 'next') => {
      const cursor = direction === 'previous' ? before : after
      if (active || cursor === undefined) {
        return false
      }
      const request = new AbortController()
      active = request
      const { pages } = current
      publish(snapshot(pages, 'pending'))
      const receive = History.bindCause(publish)
      let page: P
      let previous: C | undefined
      let next: C | undefined
      try {
        const result = await History.request(key, [state], () =>
          options.load(cursor, request.signal)
        )
        if (active !== request) {
          return false
        }
        page = structuredClone(result)
        previous =
          direction === 'previous' || !pages.length
            ? options.previous?.(page)
            : before
        next = direction === 'next' ? options.next(page) : after
      } catch (error) {
        if (active === request) {
          active = undefined
          receive(snapshot(pages, 'error', error))
        }
        return false
      }
      if (active !== request) {
        return false
      }
      active = undefined
      before = previous
      after = next
      receive(
        snapshot(direction === 'previous' ? [page, ...pages] : [...pages, page])
      )
      return true
    }
  ).getFn()

  const reset = new Mutation(
    key + '.reset',
    [state],
    (_, initial: C = options.initial) => {
      const request = active
      active = undefined
      before = undefined
      after = initial
      publish(snapshot([]))
      request?.abort()
    }
  ).getFn()

  return { state, load, reset }
}
