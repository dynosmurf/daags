import { History, type State } from '@daags/core'

export interface AutosaveOptions<S, Write, Reply> {
  delayMs?: number
  /** Compute a patch from current state. Return undefined to skip this attempt. */
  prepare: (state: S) => Write | undefined
  save: (write: Write) => Promise<Reply>
  started?: (state: S, write: Write) => S
  received: (state: S, reply: Reply, write: Write) => S
  failed: (state: S, error: unknown, write: Write) => S
}

/** Serialize writes and use the live draft as the only queued intent. */
export function createAutosave<S, Write, Reply>(
  key: string,
  state: State<S>,
  options: AutosaveOptions<S, Write, Reply>
) {
  const delay = options.delayMs ?? 500
  if (!Number.isFinite(delay) || delay < 0) {
    throw new RangeError('Expected a non-negative autosave delay')
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let saving = false
  let users = 0
  let release: (() => void) | undefined

  function schedule() {
    if (users && !saving) {
      clearTimeout(timer)
      timer = setTimeout(saveNow, delay)
    }
  }

  async function saveNow() {
    clearTimeout(timer)
    if (saving) {
      return false
    }
    const write = options.prepare(state.get())
    if (write === undefined) {
      return false
    }
    saving = true
    // Capture the request's cause inside its synchronous entry point. Apply
    // the reply to the current input, never to a captured pre-request draft.
    const update: typeof state.update = (change) => state.update(change)
    let apply = update
    try {
      let reply: Reply
      try {
        reply = await History.request(key, [state], () => {
          apply = History.bindCause(update)
          const { started } = options
          if (started) {
            apply((current) => started(current, write))
          }
          return options.save(write)
        })
      } catch (error) {
        // Do not automatically retry a rejected write. A retry or a further
        // edit can call prepare again with the latest draft.
        apply((current) => options.failed(current, error, write))
        return false
      }
      apply((current) => options.received(current, reply, write))
    } finally {
      saving = false
    }
    // Undo may have made the draft look clean against the old base. Only now
    // can we decide whether another (possibly compensating) patch is needed.
    schedule()
    return true
  }

  function start() {
    if (++users === 1) {
      try {
        release = state.subscribe(schedule)
      } catch (error) {
        users--
        clearTimeout(timer)
        throw error
      }
    }
    let stopped = false
    return () => {
      if (!stopped) {
        stopped = true
        if (--users === 0) {
          clearTimeout(timer)
          const stop = release
          release = undefined
          stop?.()
        }
      }
    }
  }

  return { start, saveNow }
}
