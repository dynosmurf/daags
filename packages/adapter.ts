import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { declarations } from './declarations'

// Adapters share the application's core and framework instances. In particular,
// a bundled second core would have its own history and entity registry.
export function adapter(dir: string, framework: 'vue' | 'svelte') {
  const name = 'daags-' + framework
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
        external: ['@daags/core', framework],
        output: { globals: { '@daags/core': 'daags-core', vue: 'Vue' } }
      }
    },
    plugins: [declarations()]
  })
}
