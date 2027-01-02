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
  for (const name of ['core', 'hooks', 'visualizer']) {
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
    import { Entity, History, Mutation } from '@daags/core'
    import { ReplayBoundary, useEntity } from '@daags/hooks'
    import { StateGraph } from '@daags/visualizer'
    import { createRequire } from 'node:module'

    // A dependency may use require() even when the application is ESM.
    const require = createRequire(import.meta.url)
    const cjs = require('@daags/core')
    assert.equal(Entity, cjs.Entity)
    assert.equal(History, cjs.History)
    assert.equal(Mutation, cjs.Mutation)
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
    import { Entity, type HistoryEvent } from '@daags/core'
    import { ReplayBoundary, useEntity, useReplayFrame } from '@daags/hooks'
    import { StateGraph, type ReplayListener } from '@daags/visualizer'
    import { read, cjsNode } from './consumer.cjs'
    const n = new Entity('n', [], async () => 42)
    const onReplayFrame: ReplayListener = (frame: HistoryEvent | null) => {}
    const view = (frame: ReturnType<typeof useReplayFrame>): Parameters<typeof ReplayBoundary>[0] =>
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
    import { Entity } from '@daags/core'
    import { useEntity } from '@daags/hooks'
    import { StateGraph } from '@daags/visualizer'
    export const cjsNode = new Entity('cjs', [], () => 1)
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
