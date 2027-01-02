// Exercise the tarballs without the workspace's Vite or TypeScript aliases.
import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  symlinkSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const cwd = mkdtempSync(join(tmpdir(), 'daags-consumer-'))
const run = (cmd, args) => execFileSync(cmd, args, { cwd, stdio: 'inherit' })

try {
  for (const name of [
    'core',
    'async',
    'hooks',
    'svelte',
    'vue',
    'visualizer'
  ]) {
    const dir = resolve('packages', name)
    const pkg = require(join(dir, 'package.json'))
    const dest = join(cwd, 'node_modules', pkg.name)
    mkdirSync(dest, { recursive: true })
    execFileSync('pnpm', ['pack', '--pack-destination', cwd], { cwd: dir })
    run('tar', [
      '-xzf',
      `daags-${name}-${pkg.version}.tgz`,
      '--strip-components=1',
      '-C',
      dest
    ])
  }
  // Use the same third-party dependencies as the lockfile.
  mkdirSync(join(cwd, 'node_modules/@types'))
  for (const name of ['vue', 'svelte']) {
    symlinkSync(
      resolve('packages', name, 'node_modules', name),
      join(cwd, 'node_modules', name)
    )
  }
  for (const name of [
    'react',
    'react-dom',
    '@types/react',
    '@types/react-dom'
  ]) {
    symlinkSync(
      resolve('packages/hooks/node_modules', name),
      join(cwd, 'node_modules', name)
    )
  }
  writeFileSync(
    join(cwd, 'consumer.cjs'),
    `
    const assert = require('node:assert/strict')
    assert.equal(typeof require('@daags/core').Entity, 'function')
    assert.equal(typeof require('@daags/core').State, 'function')
    const { resource, createPager, createAutosave, connectPush } = require('@daags/async')
    assert.ok(resource('read', [], () => 1) instanceof require('@daags/core').Entity)
    for (const fn of [createPager, createAutosave, connectPush]) assert.equal(typeof fn, 'function')
    assert.equal(typeof require('@daags/vue').useView, 'function')
    assert.equal(typeof require('@daags/svelte').toStore, 'function')
    assert.equal(typeof require('@daags/hooks').useEntity, 'function')
    assert.equal(typeof require('@daags/visualizer').StateGraph, 'function')
  `
  )
  writeFileSync(
    join(cwd, 'consumer.mjs'),
    `
    import assert from 'node:assert/strict'
    import { createElement } from 'react'
    import { renderToStaticMarkup } from 'react-dom/server'
    import { createView, Entity, History, Mutation, State } from '@daags/core'
    import { resource, createPager } from '@daags/async'
    import { effectScope } from 'vue'
    import { useView } from '@daags/vue'
    import { toStore } from '@daags/svelte'
    import { ReplayBoundary, useEntity } from '@daags/hooks'
    import { StateGraph } from '@daags/visualizer'
    import { createRequire } from 'node:module'

    // A dependency may use require() even when the application is ESM.
    const require = createRequire(import.meta.url)
    const cjs = require('@daags/core')
    assert.equal(Entity, cjs.Entity)
    assert.equal(History, cjs.History)
    assert.equal(Mutation, cjs.Mutation)
    assert.equal(State, cjs.State)
    const qty = new State('quantity', 2)
    const doubled = resource('doubled', [qty], async ([q]) => q.getState() * 2)
    assert.ok(doubled instanceof cjs.Entity)
    doubled.mount()
    await doubled.pendingPromise
    assert.equal(doubled.getState(), 4)
    doubled.unmount()
    const pages = createPager('archive', {initial: 0, load: async n => n, next: () => undefined})
    pages.state.mount()
    assert.equal(await pages.load(), true)
    assert.deepEqual(pages.state.getState().pages, [0])
    assert.equal(Entity.registered.archive, pages.state)
    pages.state.unmount()
    const cart = createView({ qty })
    const scope = effectScope()
    const current = scope.run(() => useView(cart))
    const values = []
    const off = toStore(cart, s => s.nodes.qty.value).subscribe(v => values.push(v))
    assert.equal(qty.getDirectMounts(), 1)
    qty.update(n => n + 1)
    assert.equal(current.value.nodes.qty.value, 3)
    assert.deepEqual(values, [2, 3])
    scope.stop()
    off()
    assert.equal(qty.isMounted(), false)
    let value = 1
    const node = new Entity('consumer', [], () => value)
    const child = new cjs.Entity('child', [node], () => 2 * node.getState())
    child.mount()
    const seen = []
    child.onChange(() => seen.push(child.getState()))
    value++
    node.refresh()
    assert.deepEqual(seen, [4])
    assert.equal(typeof useEntity, 'function')
    assert.match(renderToStaticMarkup(createElement(StateGraph)), /child/)
    const inspector = require('@daags/visualizer').StateGraph
    assert.match(renderToStaticMarkup(createElement(inspector)), /consumer/)
    // A CommonJS child must see the ESM parent's read-only frame.
    const hooks = require('@daags/hooks')
    const frame = { id: 1, hasSnapshot: true, snapshot: History.capture() }
    value++
    node.refresh()
    function Child() {
      return createElement('output', null, hooks.useEntity(child))
    }
    const replay = createElement(ReplayBoundary, {
      frame,
      preview: createElement(Child),
      children: 'Live'
    })
    assert.match(renderToStaticMarkup(replay), /<output>4</)
    assert.equal(child.getState(), 6)
  `
  )
  writeFileSync(
    join(cwd, 'consumer.mts'),
    `
    import { createView, Entity, Mutation, State, type HistoryEvent } from '@daags/core'
    import { resource, createPager, createAutosave, connectPush } from '@daags/async'
    import { useView } from '@daags/vue'
    import { toStore } from '@daags/svelte'
    import type { Readable } from 'svelte/store'
    import { ReplayBoundary, useEntity, useReplayFrame } from '@daags/hooks'
    import { StateGraph, type ReplayListener } from '@daags/visualizer'
    import { read, cjsNode, cjsState } from './consumer.cjs'
    const quantity = new State('quantity', 2)
    const lookup = resource('label', [quantity, cjsState], async ([q, text], signal) =>
      signal.aborted ? null : text.get() + q.get().toFixed())
    const caption: string | null = lookup.getState()
    const readVersion = async (): Promise<{ revision: number } | null> => ({ revision: 1 })
    const versioned = resource('versioned', [], readVersion, {
      keepPrevious: true,
      equals: (a, b) => a.revision === b.revision
    })
    const selected = new Entity('selected', [versioned], ([v]) => v.getState()!.revision, {
      equals: Object.is
    })
    const revision: number | null = selected.getState()
    // @ts-expect-error Object.is must not erase the inferred result type.
    const text: string | null = selected.getState()
    // @ts-expect-error The comparator must accept the entity's result type.
    new Entity('invalid', [], () => 1, { equals: (a: string, b: string) => a === b })
    type Versioned = { id: number; revision: number }
    const byRevision = (a: Versioned, b: Versioned) => a.revision === b.revision
    // @ts-expect-error An entity with only an ID cannot supply a revision to its comparator.
    new Entity('object', [], () => ({ id: 1 }), { equals: byRevision })
    const pager = createPager('orders', {
      initial: 0, load: async (n, signal) => ({ id: n.toFixed() }), next: () => undefined
    })
    const id: string | undefined = pager.state.getState()?.pages[0].id
    pager.load('previous')
    // @ts-expect-error Only a numeric cursor can reset this pager.
    pager.reset('bad')
    createAutosave('quantitySave', quantity, {
      prepare: n => n, save: async n => n.toFixed(),
      received: (n, text) => n + text.length, failed: n => n
    })
    connectPush('delta', quantity, (send: (v: number) => void) => () => {}, (n, v) => n + v)
    const view = createView({ quantity, cjsState })
    const status = useView(view)
    const count: number | null = status.value.nodes.quantity.value
    const label: Readable<string | null> = toStore(view, s => s.nodes.cjsState.value)
    const adjust = new Mutation('adjust', [quantity], ({ quantity }, by: number) => {
      quantity.update(n => n + by)
      return by
    })
    const added: number = view.run(adjust, 1)
    // @ts-expect-error The mutation keeps its argument type across a view.
    view.run(adjust, 'bad')
    // @ts-expect-error A numeric root rejects non-numeric writes.
    quantity.set('bad')
    const n = new Entity('n', [], async () => 42)
    const onReplayFrame: ReplayListener = (frame: HistoryEvent | null) => {}
    const boundary = (frame: ReturnType<typeof useReplayFrame>): Parameters<typeof ReplayBoundary>[0] =>
      ({ frame, children: null })
    const useValue = (): number | null => useEntity(n)
    const useCjs = (): number | null => read(n)
    const useEsm = (): number | null => useEntity(cjsNode)
    const dynamic = new Entity('dynamic', [], () => 0)
    dynamic.addParent(n)
    dynamic.getParents()[0].getState()
  `
  )
  writeFileSync(
    join(cwd, 'consumer.cts'),
    `
    import { Entity, State } from '@daags/core'
    import { useEntity } from '@daags/hooks'
    import { StateGraph } from '@daags/visualizer'
    import { resource } from '@daags/async'
    export const fetched = resource('fetched', [], async () => 1)
    export const cjsNode = new Entity('cjs', [], () => 1)
    export const cjsState = new State('title', 'Cart')
    export const read = useEntity
  `
  )
  writeFileSync(
    join(cwd, 'browser.mts'),
    `
    // @ts-expect-error The browser ESM bundle only exports named members.
    import core from '@daags/core'
  `
  )
  run(process.execPath, ['consumer.cjs'])
  run(process.execPath, ['consumer.mjs'])
  for (const [module, resolution] of [
    ['esnext', 'bundler'],
    ['nodenext', 'nodenext']
  ]) {
    run(process.execPath, [
      require.resolve('typescript/bin/tsc'),
      '--strict',
      '--noEmit',
      '--target',
      'es2022',
      '--module',
      module,
      '--moduleResolution',
      resolution,
      'consumer.mts',
      'consumer.cts',
      ...(resolution === 'bundler' ? ['browser.mts'] : [])
    ])
  }
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
