import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Component specs only: the node:test suite under test/**/*.test.ts keeps running on node:test.
export default defineConfig({
  plugins: [vue()],
  define: { __APP_VERSION__: JSON.stringify('0.0.0-test'), __APP_COMMIT__: JSON.stringify('') },
  resolve: {
    alias: {
      // the service worker hook is a build-time virtual module; tests need no worker
      'virtual:pwa-register/vue': fileURLToPath(
        new URL('./test/components/stubs/pwa-register.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'happy-dom',
    include: ['test/components/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.vue'],
      reporter: ['text', 'lcovonly'],
      reportsDirectory: 'coverage/components',
    },
  },
})
