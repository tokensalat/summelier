import { expect, test } from '@playwright/test'

// the runtime, SymPy and the precache of both are tens of megabytes
const LOAD_TIMEOUT_MS = 120_000

test('SymPy loads again on a second visit while offline', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Chromium only: the offline switch is set on the context')
  test.setTimeout(3 * LOAD_TIMEOUT_MS)
  const ready = page.getByRole('status').filter({ hasText: 'SymPy ready' })

  await page.goto('/')
  await expect(ready).toBeAttached({ timeout: LOAD_TIMEOUT_MS })
  // ready resolves once the service worker is active, which is after it has precached everything
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))

  await context.setOffline(true)
  try {
    // only the service worker may answer: the HTTP cache would hide a file missing from the precache
    const session = await context.newCDPSession(page)
    await session.send('Network.clearBrowserCache')
    await page.reload()
    await expect(ready).toBeAttached({ timeout: LOAD_TIMEOUT_MS })
  } finally {
    await context.setOffline(false)
  }
})
