import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { declarations } from '../declarations'
import tsconfigPaths from 'vite-tsconfig-paths'

export default defineConfig({
  build: {
    sourcemap: true,
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      name: 'daags-core',
      fileName: (format) =>
        format === 'cjs' ? 'daags-core.cjs' : `daags-core.${format}.js`,
      formats: ['es', 'cjs', 'umd']
    }
  },
  plugins: [declarations(), tsconfigPaths()]
})
