import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { declarations } from './declarations'

// Adapters share the application's core and framework instances. In particular,
// a bundled second core would have its own history and entity registry.
export function adapter(dir: string, module: 'vue' | 'svelte' | 'async') {
  const name = 'daags-' + module
  const external =
    module === 'async' ? ['@daags/core'] : ['@daags/core', module]
  return defineConfig({
    build: {
      sourcemap: true,
      lib: {
        entry: resolve(dir, 'src/index.ts'),
        name,
        fileName: (format) =>
          format === 'cjs' ? name + '.cjs' : name + '.' + format + '.js',
        formats: ['es', 'cjs', 'umd']
      },
      rollupOptions: {
        external,
        output: { globals: { '@daags/core': 'daags-core', vue: 'Vue' } }
      }
    },
    plugins: [declarations()]
  })
}
