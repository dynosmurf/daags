import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { svelte } from '@sveltejs/vite-plugin-svelte'

const path = (value: string) => fileURLToPath(new URL(value, import.meta.url))

export default defineConfig({
  base: './',
  plugins: [vue(), svelte()],
  // Discover the inspector's JSX runtime up front. Discovering it on the
  // first graph open forces a dev-server reload and loses the recorded cart.
  optimizeDeps: { include: ['react/jsx-dev-runtime', 'react-dom/client'] },
  resolve: {
    alias: {
      '@daags/core': path('../../packages/core/src'),
      '@daags/svelte': path('../../packages/svelte/src'),
      '@daags/vue': path('../../packages/vue/src'),
      '@daags/visualizer': path('../../packages/visualizer/src')
    }
  },
  build: {
    rollupOptions: {
      input: { demo: path('index.html'), vanilla: path('vanilla.html') }
    }
  }
})
