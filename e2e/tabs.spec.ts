import { expect, test, type Page } from '@playwright/test'

// a phone reaches a tab by tap, a desktop by click
async function chooseTab(page: Page, name: string) {
  const tab = page.getByRole('tab', { name, exact: true })
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  if (coarse) await tab.tap()
  else await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
}

// what each tab's panel shows once it is the selected one
const PANELS: Record<string, (page: Page) => ReturnType<Page['getByLabel']>> = {
  Calc: (page) => page.getByLabel('Expression'),
  Graph: (page) => page.locator('.graph canvas'),
  Matrix: (page) => page.getByText('Matrix is coming soon.'),
  Vars: (page) => page.getByText('No variables yet. Try x = 2+4'),
  Docs: (page) => page.getByRole('heading', { name: 'Changelog', exact: true }),
  Settings: (page) => page.getByRole('checkbox', { name: /^Show hints/ }),
}

test('every tab is selected alone and shows its own panel', async ({ page }) => {
  await page.goto('/')

  for (const [name, panel] of Object.entries(PANELS)) {
    await chooseTab(page, name)
    await expect(page.getByRole('tab', { selected: true })).toHaveCount(1)
    await expect(panel(page), `${name} panel`).toBeVisible()
  }
})

test('the Vars tab shows a defined variable', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('x = 2+4')
  await field.press('Enter')

  await chooseTab(page, 'Vars')

  await expect(page.getByRole('tabpanel').locator('.katex')).toHaveCount(1)
})
