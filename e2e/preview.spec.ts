import { expect, test, type Page } from '@playwright/test'

const VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 390, height: 400 },
]

async function openCalc(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport)
  await page.goto('/')
  return page.getByLabel('Expression')
}

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`a typed input shows its result inside the screen at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill('2+3*4')

    const preview = page.locator('.preview')
    await expect(preview).toContainText('14')

    const screenBox = await page.locator('.screen').boundingBox()
    const previewBox = await preview.boundingBox()
    if (!screenBox || !previewBox) throw new Error('screen or preview has no box')
    expect(previewBox.y).toBeGreaterThanOrEqual(screenBox.y)
    expect(previewBox.y + previewBox.height).toBeLessThanOrEqual(screenBox.y + screenBox.height)
  })

  test(`a typed input leaves the history unchanged at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill('1+1')
    await field.press('Enter')
    const entries = page.locator('.screen .entry')
    const before = await entries.allTextContents()

    await field.fill('2+3*4')
    await expect(page.locator('.preview')).toContainText('14')

    await expect(entries).toHaveText(before)
  })

  test(`Enter clears the result at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill('2+3*4')
    await expect(page.locator('.preview')).toContainText('14')

    await field.press('Enter')

    await expect(page.locator('.preview')).toHaveCount(0)
  })

  test(`a shown result does not scroll the page at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill('2+3*4')
    await expect(page.locator('.preview')).toContainText('14')

    const scroll = await page.evaluate(() => ({
      pageScrollable: document.documentElement.scrollHeight > document.documentElement.clientHeight,
      windowY: window.scrollY,
    }))
    expect(scroll.pageScrollable).toBe(false)
    expect(scroll.windowY).toBe(0)
  })
}
