import { expect, test } from '@playwright/test'

test('the page asks for the whole screen so notches and the home indicator can be padded', async ({
  page,
}) => {
  await page.goto('/')
  const content = await page.locator('meta[name=viewport]').getAttribute('content')
  expect(content).toContain('viewport-fit=cover')
})

test('the browser chrome is tinted with the app background', async ({ page }) => {
  await page.goto('/')
  const themeColour = page.locator('meta[name=theme-color]')
  await expect(themeColour).toHaveCount(1)
  await expect(themeColour).toHaveAttribute('content', '#f7f5fb')
})

test('the installed app opens standalone in the app background colour', async ({ page }) => {
  const response = await page.request.get('/manifest.webmanifest')
  expect(response.ok()).toBe(true)
  const manifest = await response.json()
  expect(manifest.display).toBe('standalone')
  expect(manifest.theme_color).toBe('#f7f5fb')
  expect(manifest.background_color).toBe('#f7f5fb')
})

test.describe('landscape phone', () => {
  for (const viewport of [
    { width: 844, height: 390 },
    { width: 667, height: 375 },
  ]) {
    test(`at ${viewport.width}x${viewport.height} the page does not scroll sideways and the history stays usable`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport)
      await page.goto('/')
      test.skip(
        !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)),
        'coarse pointers only',
      )

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }))
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth)

      const screenBox = await page.locator('.screen').boundingBox()
      expect(screenBox?.height ?? 0).toBeGreaterThanOrEqual(80)
    })
  }
})
