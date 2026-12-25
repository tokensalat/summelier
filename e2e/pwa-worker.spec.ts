import { expect, test, type Page } from '@playwright/test'

const READY_TIMEOUT_MS = 15_000

// the registration is the page's, so ready resolves only once a worker is active
async function activeWorkerScript(page: Page): Promise<string> {
  return page.evaluate(
    (timeoutMs) =>
      Promise.race([
        navigator.serviceWorker.ready.then((registration) => registration.active?.scriptURL ?? ''),
        new Promise<string>((_, reject) =>
          setTimeout(
            () => reject(new Error(`no active service worker after ${timeoutMs} ms`)),
            timeoutMs,
          ),
        ),
      ]),
    READY_TIMEOUT_MS,
  )
}

test('the production build registers a service worker for the app', async ({ page }) => {
  await page.goto('/')

  expect(await activeWorkerScript(page)).toMatch(/\/sw\.js$/)
})

test('the app opens offline once its service worker controls the page', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Chromium only: the offline switch is set on the context')
  await page.goto('/')
  await activeWorkerScript(page)
  // the first load is not controlled by the worker, so a reload hands it the page
  await page.reload()
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true)

  await context.setOffline(true)
  try {
    await page.reload()
    await expect(page.getByLabel('Expression')).toBeVisible()
  } finally {
    await context.setOffline(false)
  }
})
