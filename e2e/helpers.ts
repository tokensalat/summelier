import { expect, type Page } from '@playwright/test'

// types each input into the expression field and runs it
export async function enter(page: Page, inputs: string[]) {
  const field = page.getByLabel('Expression')
  for (const input of inputs) {
    await field.fill(input)
    await field.press('Enter')
  }
}

// a phone reaches a tab by tap, a desktop by click
export async function chooseTab(page: Page, name: string) {
  const tab = page.getByRole('tab', { name, exact: true })
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  if (coarse) await tab.tap()
  else await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
}
