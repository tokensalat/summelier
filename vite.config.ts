import vue from '@vitejs/plugin-vue'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const git = (args: string) => {
  try {
    return execSync(`git ${args}`, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return '' // not a git checkout
  }
}
// package.json holds major.minor; the patch is the commit count, so every commit/build
// counts up by itself. Shown as 0.1.57+abc1234 (plain package version without git).
const sha = git('rev-parse --short HEAD')
const count = git('rev-list --count HEAD')
const full = sha ? `${version.replace(/\.\d+$/, '')}.${count}+${sha}` : version

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(full), __APP_COMMIT__: JSON.stringify(sha) },
  base: process.env.BASE ?? '/', // served from the domain root; set BASE for a subpath
  // the Pyodide runtime is staged as plain files (see scripts/fetch-pyodide.ts), not bundled
  optimizeDeps: { exclude: ['pyodide'] },
  plugins: [
    vue(),
    VitePWA({
      registerType: 'prompt',
      // Icons + head links generated from public/favicon.svg, see pwa-assets.config.ts
      pwaAssets: { config: true },
      manifest: {
        name: 'Summelier',
        short_name: 'Summelier',
        description: 'Mathematics in your pocket',
        display: 'standalone',
        theme_color: '#f7f5fb',
        background_color: '#f7f5fb',
      },
      workbox: {
        // mathjs, Compute Engine + KaTeX fonts push the bundle past the 2 MiB default;
        // pyodide/ holds the Python runtime, SymPy and its wheels, so offline use works
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}', 'pyodide/*'],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
      },
    }),
  ],
})
