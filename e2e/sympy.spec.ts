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

test.describe('when the SymPy wheel cannot be downloaded', () => {
  // the service worker would serve the wheel from its precache, past the blocked request
  test.use({ serviceWorkers: 'block' })

  test('the failure stays short, leaves the tabs free and Retry recovers', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Chromium only: it routes the requests of a worker')
    test.setTimeout(3 * LOAD_TIMEOUT_MS)
    const wheel = '**/pyodide/sympy-*.whl'
    await context.route(wheel, (route) => route.abort())

    await page.goto('/')
    const overlay = page.locator('.sympy.failed')
    await expect(overlay).toBeVisible({ timeout: LOAD_TIMEOUT_MS })
    await expect(overlay).toContainText('SymPy did not load: ')
    await expect(overlay).not.toContainText('Traceback')
    await expect(page.getByRole('status').filter({ hasText: 'Traceback' })).toHaveCount(0)

    const clearOfTabs = async () => {
      const box = (await overlay.boundingBox())!
      const tabs = (await page.getByRole('tablist').boundingBox())!
      const apart = box.y + box.height <= tabs.y || tabs.y + tabs.height <= box.y
      expect(apart, `overlay ${JSON.stringify(box)}, tabs ${JSON.stringify(tabs)}`).toBe(true)
    }
    await clearOfTabs()

    // any other long reason must not cover the page either
    const height = (await overlay.boundingBox())!.height
    const text = overlay.locator('span')
    const short = await text.textContent()
    await text.evaluate((span) => {
      span.textContent = 'SymPy did not load: ' + 'a very long reason '.repeat(60)
    })
    expect((await overlay.boundingBox())!.height).toBeLessThanOrEqual(height + 40)
    await clearOfTabs()
    await text.evaluate((span, value) => {
      span.textContent = value
    }, short)

    await context.unroute(wheel)
    await overlay.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'SymPy ready' })).toBeAttached({
      timeout: LOAD_TIMEOUT_MS,
    })
  })
})
