import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { declarations } from '../declarations'
import tsconfigPaths from 'vite-tsconfig-paths'

export default defineConfig({
  build: {
    sourcemap: true,
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      name: 'daags-visualizer',
      fileName: (format) =>
        format === 'cjs'
          ? 'daags-visualizer.cjs'
          : `daags-visualizer.${format}.js`,
      formats: ['es', 'cjs', 'umd']
    },
    rollupOptions: {
      external: ['react', 'react-dom', '@daags/core'], // Mark dependencies as external
      output: {
        globals: {
          react: 'React',
          '@daags/core': 'daags-core',
          'react-dom': 'ReactDOM'
        }
      }
    }
  },
  plugins: [declarations(), tsconfigPaths()]
})
