import { expect, test, type Page } from '@playwright/test'
import { chooseTab } from './helpers.ts'

// the reading's y, as the screen reader announces it: "g: x = 0, y = 1"
async function plottedY(page: Page): Promise<number> {
  const text = (await page.locator('.point-announce').textContent()) ?? ''
  const match = /y = (-?[\d.]+)/.exec(text)
  if (!match) throw new Error(`no reading in "${text}"`)
  return Number(match[1])
}

test('moving the slider of a free parameter moves the plotted point', async ({ page }) => {
  await page.goto('/')
  await chooseTab(page, 'Graph')
  const field = page.getByLabel('Expression')
  await field.fill('g(x) = a + x')
  await field.press('Enter')

  // Enter on the focused canvas puts a point at the view centre, x = 0, where y is a
  const canvas = page.locator('.plot canvas')
  await canvas.focus()
  await canvas.press('Enter')
  await expect(page.locator('.point-label')).toBeVisible()
  await expect.poll(() => plottedY(page)).toBeCloseTo(1, 6)

  const slider = page.getByRole('slider', { name: 'a' })
  await slider.focus()
  for (let press = 0; press < 5; press++) await slider.press('ArrowRight')

  await expect(slider).toHaveValue('1.5')
  await expect.poll(() => plottedY(page)).toBeCloseTo(1.5, 6)
})

test('a plot recalled from history and submitted again survives a reload', async ({ page }) => {
  await page.goto('/')
  await chooseTab(page, 'Graph')
  const field = page.getByLabel('Expression')
  await field.fill('f(x) = x^2')
  await field.press('Enter')
  await expect(page.locator('.curves li')).toHaveCount(1)
  await page.locator('.curves .chip.del').click()
  await expect(page.locator('.curves li')).toHaveCount(0)

  await field.focus()
  await field.press('ArrowUp')
  await expect(field).toHaveValue('f(x) = x^2')
  await field.press('Enter')
  await expect(page.locator('.curves li')).toHaveCount(1)

  await page.reload()
  await chooseTab(page, 'Graph')
  await expect(page.locator('.curves li')).toHaveCount(1)
  await page.getByLabel('Expression').focus()
  await page.getByLabel('Expression').press('ArrowUp')
  await expect(page.getByLabel('Expression')).toHaveValue('f(x) = x^2')
})
