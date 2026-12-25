import { expect, test } from '@playwright/test'

test('the production build registers a service worker for the app', async ({ page }) => {
  await page.goto('/')

  const scriptURL = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).active?.scriptURL ?? '',
  )
  expect(scriptURL).toMatch(/\/sw\.js$/)
})

test('the installed app is named Summelier and its icons can be fetched', async ({ page }) => {
  await page.goto('/')
  const href = await page.locator('link[rel=manifest]').getAttribute('href')
  const manifestURL = new URL(href ?? '', page.url()).toString()
  const manifest = await (await page.request.get(manifestURL)).json()

  expect(manifest.name).toBe('Summelier')
  expect(manifest.icons.some((icon: { sizes: string }) => icon.sizes === '512x512')).toBe(true)
  for (const icon of manifest.icons as { src: string }[]) {
    const response = await page.request.get(new URL(icon.src, manifestURL).toString())
    expect(response.ok(), icon.src).toBe(true)
  }
})
