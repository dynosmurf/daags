import cloneDeep from 'lodash/cloneDeep'
import isEqual from 'lodash/isEqual'
import { Recording } from './recording'

type AnyEntity = Entity<unknown, string>
export type EntityDeps = AnyEntity[]
export type ValueFn<T, D extends EntityDeps = EntityDeps> = (
  deps: D
) => T | Promise<T>

export interface EntityOptions<T = unknown> {
  /** Compare non-null results. Return undefined to fall back to deep equality. */
  equals?: (
    previous: Exclude<T, null>,
    next: Exclude<T, null>
  ) => boolean | undefined
  /** Skip the defensive copy only when the entire result stays immutable. */
  immutable?: boolean
  /** Keep the last committed value during pending and error states (default true). */
  keepPrevious?: boolean
  /** Called once when a pending calculation loses its right to commit. */
  onCancel?: () => void
}

export interface EntitySnapshot<T> {
  readonly value: T | null
  readonly status: 'pending' | 'idle' | 'error'
  readonly error: unknown
}

/** A synchronous current value followed by changes, until released. */
export interface Readable<T> {
  subscribe(run: (value: T) => void): () => void
}

export interface NodeSnapshot extends EntitySnapshot<unknown> {
  key: string
  parents: string[]
  directMounts: number
  mounts: number
  pendingParentCount: number
  listenerCallers: (string | undefined)[]
}

type Snapshot = Record<string, NodeSnapshot>
type Cause = {
  id: number
  type: 'mutation' | 'refresh' | 'mount' | 'unmount' | 'request' | 'push'
  key: string
}
export type HistoryOrigin =
  | 'mutation'
  | 'direct'
  | 'request'
  | 'response'
  | 'push'
  | 'derived'
  | 'error'
type RequestInfo = { id: number; startedAt: number }
type Operation = { key: string; targets: string[] }
type Trace = { cause: Cause; derived: boolean; request?: RequestInfo }
export type HistoryEvent = Trace & {
  id: number
  timestamp: number
  origin: HistoryOrigin
  durationMs?: number
  tick: number
  hasSnapshot: boolean
  snapshot: Snapshot
} & (
    | {
        type: 'mutation'
        mutation: { key: string; deps: string[] }
        args: unknown[]
      }
    | {
        type: 'operation'
        operation: Operation
        message?: string
      }
    | {
        type: 'mount' | 'unmount' | 'get' | 'change' | 'error'
        entity: { key: string }
        async: boolean
      }
  )

// Keep the index only while an inspector is recording.
let trackedNodes: Recording | undefined

// A clock tick can contain multiple unrelated actions. Carry just their
// identity through the queue, never a reference to an earlier snapshot.
let causeId = 0
let requestId = 0
let currentCause: Cause | undefined

function newRequest(): RequestInfo {
  return { id: ++requestId, startedAt: Date.now() }
}

// Keep a short explanation of a failed write without retaining its error
// object, response or stack. An opaque rejection must still reach the caller.
function failureMessage(error: unknown) {
  try {
    const message = Object.getOwnPropertyDescriptor(error, 'message')?.value
    return typeof message === 'string' ? message.slice(0, 256) : undefined
  } catch {
    return undefined
  }
}

function newCause(type: Cause['type'], key: string): Cause {
  return { id: ++causeId, type, key }
}

function withCause<R>(cause: Cause | undefined, action: () => R) {
  const previous = currentCause
  currentCause = cause
  try {
    return action()
  } finally {
    currentCause = previous
  }
}

function updateInspection(node: AnyEntity) {
  trackedNodes?.set(node.inspect())
}

// Collect data properties without running user accessors. Debugging must
// never prevent the action, even for circular values or opaque proxies.
function captureArgument(
  value: unknown,
  seen = new WeakMap<object, unknown>()
): unknown {
  if (typeof value === 'bigint') {
    return String(value)
  }
  if (typeof value === 'function') {
    return '[Function]'
  }
  if (!value || typeof value !== 'object') {
    return value
  }
  if (seen.has(value)) {
    return seen.get(value)
  }
  // Stop recursive references and reuse already captured shared objects.
  seen.set(value, '[Circular]')
  try {
    if (value instanceof Date) {
      const date = new Date(Date.prototype.getTime.call(value))
      seen.set(value, date)
      return date
    }
    const copy = Array.isArray(value) ? [] : {}
    for (const [key, descriptor] of Object.entries(
      Object.getOwnPropertyDescriptors(value)
    )) {
      if (descriptor.enumerable && 'value' in descriptor) {
        Object.defineProperty(copy, key, {
          value: captureArgument(descriptor.value, seen),
          enumerable: true
        })
      }
    }
    seen.set(value, copy)
    return copy
  } catch {
    seen.set(value, '[Unavailable]')
    return '[Unavailable]'
  }
}

export class History {
  public static events: HistoryEvent[] = []
  private static emitter?: EventTarget

  public static get eventEmitter() {
    return (History.emitter ??= new EventTarget())
  }

  public static set eventEmitter(target: EventTarget) {
    History.emitter = target
  }

  private static sequence = 0
  private static revision = 0
  private static tick = 0
  private static tickScheduled = false
  private static capacity = 100
  private static recorders = 0

  public static getRevision() {
    return History.revision
  }

  private static emit() {
    History.revision++
    History.emitter?.dispatchEvent(new Event('event'))
  }

  public static get limit() {
    return History.capacity
  }

  public static set limit(value: number) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError('Expected a non-negative history limit')
    }
    History.capacity = value
    History.syncRecording()
    History.events.splice(0, Math.max(0, History.events.length - value))
    History.emit()
  }

  public static clear() {
    History.events.length = 0
    History.emit()
  }

  // Capture inside a mutation, before awaiting application work. Restore the
  // cause only for the callback, never for the lifetime of a shared promise.
  public static bindCause<A extends unknown[], R>(callback: (...args: A) => R) {
    const cause = currentCause
    return (...args: A) => withCause(cause, () => callback(...args))
  }

  // Record an external delivery as its own action, even when it arrives
  // while a mutation is still in flight. Never retain the incoming payload.
  public static push<R>(
    key: string,
    targets: readonly AnyEntity[],
    apply: () => R
  ) {
    const cause = newCause('push', key)
    const operation = { key, targets: targets.map((node) => node.key) }
    History.operation('push', operation, { cause, derived: false })
    return Entity.batch(() => withCause(cause, apply))
  }

  // Explicitly trace work outside entity evaluation (e.g. an HTTP write).
  // The request ID pairs individual attempts within the same action.
  public static async request<R>(
    key: string,
    targets: readonly AnyEntity[],
    run: () => Promise<R>
  ): Promise<R> {
    const cause = currentCause ?? newCause('request', key)
    const trace = { cause, derived: false, request: newRequest() }
    const operation = { key, targets: targets.map((node) => node.key) }
    History.operation('request', operation, trace)
    try {
      const result = await withCause(cause, run)
      History.operation('response', operation, trace)
      return result
    } catch (error) {
      History.operation('error', operation, trace, error)
      throw error
    }
  }

  private static operation(
    origin: 'request' | 'response' | 'error' | 'push',
    operation: Operation,
    trace: Trace,
    error?: unknown
  ) {
    if (History.limit) {
      History.append({
        ...History.frame(origin, trace),
        type: 'operation',
        operation,
        ...(origin === 'error' ? { message: failureMessage(error) } : {})
      })
    }
  }

  // Only the inspector needs a graph snapshot. Unchanged nodes share their
  // committed value and metadata across frames. Never clone a live graph.
  public static capture(): Snapshot {
    return Object.fromEntries(
      Object.values(Entity.registered).map((node) => [node.key, node.inspect()])
    )
  }

  private static syncRecording() {
    if (History.limit && History.recorders) {
      if (!trackedNodes) {
        trackedNodes = new Recording()
        for (const node of Object.values(Entity.registered)) {
          updateInspection(node)
        }
      }
    } else {
      trackedNodes = undefined
    }
  }

  public static subscribe(listener: () => void) {
    let active = true
    const notify = () => listener()
    History.recorders++
    History.syncRecording()
    History.eventEmitter.addEventListener('event', notify)
    return () => {
      if (!active) {
        return
      }
      active = false
      History.eventEmitter.removeEventListener('event', notify)
      History.recorders--
      History.syncRecording()
    }
  }

  private static append(event: HistoryEvent) {
    if (!History.tickScheduled) {
      History.tickScheduled = true
      setTimeout(() => {
        History.tick++
        History.tickScheduled = false
      }, 0)
    }
    trackedNodes?.attach(event)
    History.events.push(event)
    if (History.events.length > History.limit) {
      History.events.shift()
    }
    History.emit()
  }

  private static frame(origin: HistoryOrigin, trace: Trace) {
    const timestamp =
      origin === 'request' && trace.request
        ? trace.request.startedAt
        : Date.now()
    return {
      ...trace,
      origin,
      id: ++History.sequence,
      timestamp,
      ...(trace.request && origin !== 'request'
        ? { durationMs: Math.max(0, timestamp - trace.request.startedAt) }
        : {}),
      tick: History.tick,
      hasSnapshot: false,
      snapshot: {}
    }
  }

  public static record(
    entity: AnyEntity,
    type: 'mount' | 'unmount' | 'get' | 'change' | 'error',
    async = false,
    trace: Trace = {
      cause: currentCause ?? newCause('refresh', entity.key),
      derived: false
    }
  ) {
    if (!History.limit) {
      History.emit()
      return
    }
    updateInspection(entity)
    let origin: HistoryOrigin = trace.derived ? 'derived' : 'direct'
    if (type === 'error') {
      origin = 'error'
    } else if (trace.request) {
      origin = type === 'get' ? 'request' : 'response'
    }
    History.append({
      ...History.frame(origin, trace),
      type,
      async,
      entity: { key: entity.key }
    })
  }

  public static recordMutationEvent(
    mutation: { key: string; deps: object },
    args: unknown[]
  ) {
    const cause = newCause('mutation', mutation.key)
    if (History.limit) {
      History.append({
        ...History.frame('mutation', { cause, derived: false }),
        type: 'mutation',
        mutation: { key: mutation.key, deps: Object.keys(mutation.deps) },
        args: args.map((arg) => captureArgument(arg))
      })
    }
    return cause
  }
}

// Function to strictly infer entity mappings
export function mapEntities<const T extends readonly AnyEntity[]>(
  entities: T
): { [K in T[number]['key']]: Extract<T[number], { key: K }> } {
  return Object.fromEntries(entities.map((entity) => [entity.key, entity])) as {
    [K in T[number]['key']]: Extract<T[number], { key: K }>
  }
}

// Mutator class
export class Mutation<
  const T extends readonly AnyEntity[],
  P extends unknown[],
  M,
  Q extends string
> {
  public key: Q
  public static registered: Array<{
    key: string
    deps: Record<string, AnyEntity>
    getFn(): (...args: never[]) => unknown
  }> = []
  deps: { [K in T[number]['key']]: Extract<T[number], { key: K }> }
  private fn

  constructor(
    key: Q,
    entities: T,
    fn: (
      deps: { [K in T[number]['key']]: Extract<T[number], { key: K }> },
      ...args: P
    ) => M
  ) {
    this.key = key
    this.deps = mapEntities(entities)
    this.fn = fn
    Mutation.registered.push(this)
  }

  getFn() {
    return (...args: P) => {
      const cause = History.recordMutationEvent(this, args)
      return Entity.batch(() =>
        withCause(cause, () => this.fn(this.deps, ...args))
      )
    }
  }
}

// Promises created by an iframe or another realm have a different constructor.
function isPromiseLike<T>(value: T | PromiseLike<T>): value is PromiseLike<T> {
  return typeof (value as PromiseLike<T> | null)?.then === 'function'
}

function reportObserverError(error: unknown) {
  if (typeof reportError === 'function') {
    reportError(error)
  } else {
    // eslint-disable-next-line no-console
    console.error(error)
  }
}

function handleListenerErrors(errors: unknown[], reportOnly = false) {
  if (!errors.length) {
    return
  }
  const error =
    errors.length === 1
      ? errors[0]
      : new AggregateError(errors, 'Entity observers failed')
  if (reportOnly) {
    reportObserverError(error)
  } else {
    throw error
  }
}

export class Entity<
  T,
  K extends string,
  const D extends EntityDeps = EntityDeps
> {
  public static registered: Record<string, AnyEntity> = Object.create(null)
  private static queued = new Map<AnyEntity, Trace>()
  private static changed = new Set<AnyEntity>()
  private static mountEvents: [
    AnyEntity,
    'mount' | 'unmount',
    Trace,
    boolean
  ][] = []
  private static batching = false

  private parents: D
  private valueFn: () => T | Promise<T>
  // Only this entity calls its comparator. A private method signature keeps
  // Entity<T> usable in mixed dependency lists without relaxing the public type.
  private readonly options?: Omit<EntityOptions, 'equals'> & {
    equals?(previous: T, next: T): boolean | undefined
  }
  private children: EntityDeps = []
  private mounts = 0
  private indirectMounts = 0
  private listeners: (() => void)[] = []
  public listenerCallers: (string | undefined)[] = []
  private mountListeners: (() => void)[] = []

  private snapshot: EntitySnapshot<T> = {
    value: null,
    status: 'idle',
    error: null
  }
  private version = 0
  private parentVersions: number[] | null = null
  // Keep a failure from this calculation separate from a blocked parent's error.
  private ownFailure: { error: unknown } | null = null
  private generation = 0
  public pendingPromise: Promise<T> | null = null
  public pendingParentCount = 0

  constructor(
    public readonly key: K,
    parents: D,
    valueFn: ValueFn<T, D>,
    options?: EntityOptions<T>
  ) {
    if (Object.hasOwn(Entity.registered, key)) {
      throw new Error(`Duplicate entity key: ${key}`)
    }
    if (new Set(parents).size !== parents.length) {
      throw new Error(`Duplicate parent of ${key}`)
    }
    this.options = options && { ...options }
    this.parents = [...parents] as D
    this.valueFn = () => valueFn([...this.parents] as D)
    for (const parent of parents) {
      parent.children.push(this)
    }
    Entity.registered[key] = this
    updateInspection(this)
  }

  public onChange(listener: () => void, caller?: string) {
    this.listeners.push(listener)
    this.listenerCallers.push(caller)
    updateInspection(this)
  }

  /** Acquire this branch, emit the current snapshot, and release exactly once. */
  public subscribe(
    run: (snapshot: EntitySnapshot<T>) => void,
    caller?: string
  ) {
    let previous: EntitySnapshot<T> | undefined
    let active = true
    const notify = () => {
      const next = this.getSnapshot()
      if (active && next !== previous) {
        previous = next
        run(next)
      }
    }
    const release = () => {
      if (active) {
        active = false
        this.cancelOnChange(notify)
        this.unmount()
      }
    }
    this.onChange(notify, caller)
    try {
      this.mount()
      // Already active nodes and an initial null need an explicit first read.
      notify()
      return release
    } catch (error) {
      release()
      throw error
    }
  }

  public cancelOnChange(listener: () => void) {
    const idx = this.listeners.indexOf(listener)
    if (idx >= 0) {
      this.listeners.splice(idx, 1)
      this.listenerCallers.splice(idx, 1)
      updateInspection(this)
    }
  }

  public onMountChange(listener: () => void) {
    this.mountListeners.push(listener)
  }

  public cancelOnMount(listener: () => void) {
    const idx = this.mountListeners.indexOf(listener)
    if (idx >= 0) {
      this.mountListeners.splice(idx, 1)
    }
  }

  private notify(listeners: (() => void)[], errors: unknown[]) {
    if (!listeners.length) {
      return
    }
    const generation = this.generation
    for (const listener of [...listeners]) {
      // A previous listener can release and even remount this same node.
      if (generation !== this.generation) {
        break
      }
      try {
        listener()
      } catch (error) {
        errors.push(error)
      }
    }
  }

  public notifyListeners() {
    const errors: unknown[] = []
    this.notify(this.listeners, errors)
    handleListenerErrors(errors)
  }

  public getParents(): EntityDeps {
    return [...this.parents]
  }

  public getChildren() {
    return [...this.children]
  }

  public addParent(parent: AnyEntity) {
    if (this.isMounted()) {
      throw new Error('Cannot change dependencies while mounted')
    }
    if (this.parents.includes(parent)) {
      return
    }
    const ancestors = new Set([parent])
    for (const node of ancestors) {
      if (node === this) {
        throw new Error(`Cyclic dependency at ${this.key}`)
      }
      node.parents.forEach((p) => ancestors.add(p))
    }
    this.parents.push(parent)
    parent.children.push(this)
    updateInspection(this)
  }

  public addChild(child: AnyEntity) {
    child.addParent(this)
  }

  public getSnapshot() {
    return this.snapshot
  }

  public getState() {
    return this.snapshot.value
  }

  public inspect(): NodeSnapshot {
    return {
      ...this.snapshot,
      key: this.key,
      parents: this.parents.map((p) => p.key),
      directMounts: this.getDirectMounts(),
      mounts: this.mounts,
      pendingParentCount: this.pendingParentCount,
      listenerCallers: this.listenerCallers.filter(Boolean)
    }
  }

  public isMounted() {
    return this.mounts > 0
  }

  public getDirectMounts() {
    return this.mounts - this.indirectMounts
  }

  public getTotalMounts() {
    return this.mounts
  }

  // Each active child holds one reference on its parents, regardless of
  // the number of paths or direct subscriptions that lead to that child.
  public mount(direct = true) {
    Entity.batch(() => this.changeMount(1, direct))
  }

  public unmount(direct = true) {
    Entity.batch(() => this.changeMount(-1, direct))
  }

  // Reserve the active edge first. Observers may reenter either operation,
  // so defer them until the entire branch has acquired or released its inputs.
  private changeMount(
    delta: 1 | -1,
    direct: boolean,
    cause = currentCause ??
      newCause(delta === 1 ? 'mount' : 'unmount', this.key)
  ) {
    if (delta < 0 && !(direct ? this.getDirectMounts() : this.indirectMounts)) {
      return
    }
    this.mounts += delta
    if (!direct) {
      this.indirectMounts += delta
    }
    const first = delta === 1 && this.mounts === 1
    const cancel =
      !this.mounts && !!this.pendingPromise && !!this.options?.onCancel
    if (!this.isMounted()) {
      Entity.changed.delete(this)
      ++this.generation
      this.pendingPromise = null
      this.pendingParentCount = 0
      this.parentVersions = null
      this.ownFailure = null
      this.snapshot = { value: null, status: 'idle', error: null }
    }
    updateInspection(this)
    if (first || !this.isMounted()) {
      for (const parent of this.parents) {
        parent.changeMount(delta, false, cause)
      }
    }
    const trace = { cause, derived: !direct }
    if (first) {
      Entity.queued.set(this, trace)
    }
    Entity.mountEvents.push([
      this,
      delta === 1 ? 'mount' : 'unmount',
      trace,
      cancel
    ])
  }

  // Process a synchronous group of writes as a single update. Mark a node
  // once during traversal, then reverse postorder puts every parent first.
  public static batch<R>(action: () => R): R {
    if (Entity.batching) {
      return action()
    }
    Entity.batching = true
    const errors: unknown[] = []
    let result: R | undefined
    let completed = false
    try {
      result = action()
      completed = true
      return result
    } finally {
      try {
        Entity.flush(errors)
      } finally {
        Entity.batching = false
      }
      // A failed observer must not replace an action error or lose an
      // in-flight write and leave its rejection without a caller.
      if (errors.length) {
        handleListenerErrors(errors, !completed || isPromiseLike(result))
      }
    }
  }

  private static flush(errors: unknown[]) {
    while (
      Entity.mountEvents.length ||
      Entity.queued.size ||
      Entity.changed.size
    ) {
      // The live queue also includes setup triggered by other mount observers.
      for (const [node, type, trace, cancel] of Entity.mountEvents) {
        // Run cancellation only after the whole branch released its inputs.
        if (cancel) {
          node.cancel()
        }
        History.record(node, type, false, trace)
        node.notify(node.mountListeners, errors)
      }
      Entity.mountEvents.length = 0
      const visited = new Set<AnyEntity>()
      const order: [AnyEntity, number, Trace][] = []
      const visit = (node: AnyEntity, input: Trace) => {
        if (!node.isMounted() || visited.has(node)) {
          return
        }
        visited.add(node)
        // Explicit refreshes remain direct even when the node has parents.
        const trace = Entity.queued.get(node) ?? input
        const downstream = { cause: trace.cause, derived: true }
        node.children.forEach((child) => visit(child, downstream))
        order.push([node, node.generation, trace])
      }
      Entity.queued.forEach((trace, node) => visit(node, trace))
      Entity.queued.clear()
      for (const [node, generation, trace] of order.reverse()) {
        // A history subscriber can release or remount a branch mid-pass.
        if (generation === node.generation) {
          node.evaluate(trace)
        }
      }
      for (const node of Entity.changed) {
        Entity.changed.delete(node)
        if (node.isMounted()) {
          node.notify(node.listeners, errors)
        }
      }
    }
  }

  public handleParentChange() {
    if (this.isMounted()) {
      Entity.batch(() =>
        Entity.queued.set(this, {
          cause: currentCause ?? newCause('refresh', this.key),
          derived: false
        })
      )
    }
  }

  public refresh() {
    this.parentVersions = null
    this.handleParentChange()
  }

  private cancel() {
    try {
      this.options?.onCancel?.()
    } catch (error) {
      reportObserverError(error)
    }
  }

  private invalidate() {
    const generation = ++this.generation
    if (this.pendingPromise) {
      this.pendingPromise = null
      this.cancel()
    }
    // A cancellation listener can unmount or remount the branch.
    return generation
  }

  private evaluate(trace: Trace) {
    // Re-read direct inputs on every wakeup. This covers late attachment
    // and a blocked input settling without changing its value.
    let pending = 0
    let failed: AnyEntity | undefined
    const previous = this.parentVersions
    let changed = !previous || !this.parents.length
    for (let i = 0; i < this.parents.length; i++) {
      const parent = this.parents[i]
      if (parent.snapshot.status === 'pending') {
        pending++
      } else if (parent.snapshot.status === 'error') {
        failed ??= parent
      }
      if (!changed && previous && parent.version !== previous[i]) {
        changed = true
      }
    }
    if (pending !== this.pendingParentCount) {
      this.pendingParentCount = pending
      updateInspection(this)
    }
    if (failed || this.pendingParentCount) {
      if (this.pendingPromise || this.options?.keepPrevious === false) {
        // Recompute after recovery even if the parent returns an equal value.
        this.parentVersions = null
      }
      if (this.pendingPromise && this.invalidate() !== this.generation) {
        return
      }
      this.publish(trace, failed ? 'error' : 'pending', failed?.snapshot.error)
      return
    }

    if (!changed) {
      if (!this.pendingPromise) {
        this.publish(
          trace,
          this.ownFailure ? 'error' : 'idle',
          this.ownFailure?.error
        )
      }
      return
    }

    this.ownFailure = null
    if (this.parents.length) {
      const versions = (this.parentVersions ??= [])
      for (let i = 0; i < this.parents.length; i++) {
        versions[i] = this.parents[i].version
      }
    }
    const generation = this.invalidate()
    if (generation !== this.generation) {
      return
    }
    try {
      const result = this.valueFn()
      if (isPromiseLike(result)) {
        // Always observe rejections, even if the calculation released its own
        // last mount before returning. Only the current activation can publish.
        const promise = Promise.resolve(result)
        const attempt = { ...trace, request: newRequest() }
        promise
          .then(
            (value) => this.settle(generation, attempt, { value }),
            (error) => this.settle(generation, attempt, { error })
          )
          .catch(reportObserverError)
        if (generation === this.generation) {
          this.pendingPromise = promise
          if (this.snapshot.status === 'pending') {
            // A restart or a previously blocked child can start a request
            // without changing node status or notifying entity listeners.
            History.record(this, 'get', false, attempt)
          } else {
            this.publish(attempt, 'pending')
          }
        } else {
          // The loader itself released its last mount.
          this.cancel()
        }
      } else if (generation === this.generation) {
        this.commit(trace, result)
      }
    } catch (error) {
      if (generation === this.generation) {
        this.fail(trace, error)
      }
    }
  }

  private fail(trace: Trace, error: unknown, async = false) {
    this.ownFailure = { error }
    this.publish(trace, 'error', error, async)
  }

  private settle(
    generation: number,
    trace: Trace,
    result: { value: T } | { error: unknown }
  ) {
    if (generation !== this.generation || !this.isMounted()) {
      return
    }
    Entity.batch(() => {
      this.pendingPromise = null
      if ('error' in result) {
        this.fail(trace, result.error, true)
      } else {
        try {
          this.commit(trace, result.value, true)
        } catch (error) {
          if (generation === this.generation) {
            this.fail(trace, error, true)
          }
        }
      }
      const downstream = { cause: trace.cause, derived: true }
      this.children.forEach((child) => Entity.queued.set(child, downstream))
    })
  }

  private commit(trace: Trace, value: T, async = false) {
    const generation = this.generation
    const previous = this.snapshot.value
    // Null also represents an unmounted or cleared result. Always publish
    // the first value and never let a comparator hide a cleared value.
    const equal =
      previous === null || value === null
        ? previous === value
        : this.options?.equals?.(previous, value) ?? isEqual(previous, value)
    // A comparison can release or remount the last reader.
    if (generation !== this.generation) {
      return
    }
    if (!equal) {
      const copy =
        this.options?.immutable ||
        value === null ||
        (typeof value !== 'object' && typeof value !== 'function')
          ? value
          : cloneDeep(value)
      this.version++
      this.snapshot = { value: copy, status: 'idle', error: null }
      Entity.changed.add(this)
      History.record(this, 'change', async, trace)
    } else {
      this.publish(trace, 'idle', null, async)
    }
  }

  private publish(
    trace: Trace,
    status: EntitySnapshot<T>['status'],
    error: unknown = null,
    async = false
  ) {
    if (status !== this.snapshot.status || error !== this.snapshot.error) {
      let value = this.snapshot.value
      if (
        status !== 'idle' &&
        this.options?.keepPrevious === false &&
        value !== null
      ) {
        value = null
        this.version++
      }
      this.snapshot = { value, status, error }
      Entity.changed.add(this)
      History.record(
        this,
        status === 'pending' ? 'get' : status === 'error' ? 'error' : 'change',
        async,
        trace
      )
    }
  }
}
