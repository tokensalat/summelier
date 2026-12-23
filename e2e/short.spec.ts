import { expect, test } from '@playwright/test'

test('a short viewport, as with the soft keyboard open, hides the header and keeps the screen usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 400 })
  await page.goto('/')

  await expect(page.locator('header')).toBeHidden()
  await expect(
    page.evaluate(() => document.documentElement.hasAttribute('data-short')),
  ).resolves.toBe(true)

  const screenBox = await page.locator('.screen').boundingBox()
  expect(screenBox?.height ?? 0).toBeGreaterThanOrEqual(100)

  const field = page.getByLabel('Expression')
  await expect(field).toBeVisible()
  const fieldBox = await field.boundingBox()
  const viewport = page.viewportSize()
  expect(fieldBox).not.toBeNull()
  expect(viewport).not.toBeNull()
  expect((fieldBox?.y ?? 0) + (fieldBox?.height ?? 0)).toBeLessThanOrEqual(viewport?.height ?? 0)
})

test('a tall viewport keeps the header visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/')

  await expect(page.locator('header')).toBeVisible()
  await expect(
    page.evaluate(() => document.documentElement.hasAttribute('data-short')),
  ).resolves.toBe(false)
})
