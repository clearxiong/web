import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    host: true,
    port: 5173
  },
  build: {
    target: 'es2020',
    modulePreload: { polyfill: false },
    minify: 'terser',
    terserOptions: {
      ecma: 2020,
      compress: { passes: 2, drop_debugger: true },
      format: { comments: false }
    }
  }
})
