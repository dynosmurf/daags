// Exercise the tarballs without the workspace's Vite or TypeScript aliases.
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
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
    import { Entity } from '@daags/core'
    import { useEntity } from '@daags/hooks'
    import { StateGraph } from '@daags/visualizer'
    const node = new Entity('consumer', [], () => 42)
    node.mount()
    assert.equal(typeof useEntity, 'function')
    assert.match(renderToStaticMarkup(createElement(StateGraph)), /consumer/)
  `
  )
  writeFileSync(
    join(cwd, 'consumer.mts'),
    `
    import { Entity } from '@daags/core'
    import { useEntity } from '@daags/hooks'
    import { StateGraph } from '@daags/visualizer'
    const n = new Entity('n', [], async () => 42)
    const useValue = (): number | null => useEntity(n)
  `
  )
  copyFileSync(join(cwd, 'consumer.mts'), join(cwd, 'consumer.cts'))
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
      'consumer.cts'
    ])
  }
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
