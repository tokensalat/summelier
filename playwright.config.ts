import { defineConfig, devices } from '@playwright/test'

const PORT = 4173
const baseURL = `http://localhost:${PORT}`
const isCI = Boolean(process.env.CI)

export default defineConfig({
  testDir: 'e2e',
  retries: isCI ? 1 : 0,
  reporter: 'html',
  use: { baseURL },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    { name: 'ios', use: { ...devices['iPhone 14'] } },
  ],
  webServer: {
    // Serves the production build, the same bundle users get
    command: `node --run build && node --run preview -- --port ${PORT} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
})
