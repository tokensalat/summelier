import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: process.env.BASE ?? '/', // set to /<repo>/ for GitHub Pages
  plugins: [
    vue(),
    VitePWA({
      registerType: 'prompt',
      // Icons + head links generated from public/favicon.svg
      pwaAssets: {},
      manifest: {
        name: 'Sumeral',
        short_name: 'Sumeral',
        description: 'Mathematics in your pocket',
        theme_color: '#1e3a8a',
        background_color: '#ffffff',
      },
      workbox: {
        // mathjs + KaTeX fonts push the bundle past the 2 MiB default
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
})
