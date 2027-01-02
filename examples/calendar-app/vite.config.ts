import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react' // Vite plugin for React
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // Serve both examples on the existing demo host, with separate entry points.
    rollupOptions: {
      input: {
        calendar: path.resolve(__dirname, 'index.html'),
        chat: path.resolve(__dirname, 'chat/index.html')
      }
    }
  },
  resolve: {
    alias: {
      '@daags/visualizer': path.resolve(
        __dirname,
        '../../packages/visualizer/src'
      ),
      '@daags/async': path.resolve(__dirname, '../../packages/async/src'),
      '@daags/core': path.resolve(__dirname, '../../packages/core/src'),
      '@daags/hooks': path.resolve(__dirname, '../../packages/hooks/src')
    }
  }
})
