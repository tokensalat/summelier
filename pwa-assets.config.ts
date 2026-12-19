import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// The logo has its own pastel background; fill the padding of maskable/apple icons with it
const background = { background: '#a8c7fa' }

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, padding: 0.1, resizeOptions: background },
    apple: { ...minimal2023Preset.apple, padding: 0.1, resizeOptions: background },
  },
  images: ['public/favicon.svg'],
})
