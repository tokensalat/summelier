import { expect, test, type Locator, type Page } from '@playwright/test'
import { chooseTab, enter } from './helpers.ts'

// what shows only while each tab is selected; the Vars rows are the panel's own direct children
const varRows = (page: Page) => page.locator('.screen > div:not(.entry):not(.preview):not(.graph)')
const MARKERS: Record<string, (page: Page) => Locator> = {
  Calc: (page) => page.locator('.screen .entry').first(),
  Graph: (page) => page.locator('.graph canvas'),
  Matrix: (page) => page.getByText('Matrix is coming soon.'),
  Vars: varRows,
  Docs: (page) => page.getByRole('heading', { name: 'Changelog', exact: true }),
  Settings: (page) => page.getByRole('checkbox', { name: /^Show hints/ }),
}

test('every tab shows its own panel and hides the others', async ({ page }) => {
  await page.goto('/')
  await enter(page, ['2+3', 'x = 2+4'])

  for (const name of ['Calc', 'Graph', 'Matrix', 'Vars', 'Docs', 'Settings', 'Calc']) {
    await chooseTab(page, name)
    for (const [panel, marker] of Object.entries(MARKERS)) {
      if (panel === name) await expect(marker(page), `${panel} shows`).toBeVisible()
      else await expect(marker(page), `${panel} hidden`).toBeHidden()
    }
  }
})

test('the Vars tab shows the defined variable, and it survives a reload with its history', async ({
  page,
}) => {
  await page.goto('/')
  await enter(page, ['x = 2+4'])

  await chooseTab(page, 'Vars')
  await expect(varRows(page).locator('annotation')).toHaveText('x = 2+4')

  await page.reload()
  await expect(page.locator('.screen .entry')).toHaveCount(1)
  await expect(page.locator('.screen .entry .in')).toHaveAttribute('aria-label', 'Insert x = 2+4')
  await chooseTab(page, 'Vars')
  await expect(varRows(page).locator('annotation')).toHaveText('x = 2+4')
})
