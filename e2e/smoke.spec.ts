import { expect, test } from '@playwright/test'

test('loads the calculator on the Calc tab', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'Summelier' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Calc' })).toHaveAttribute('aria-selected', 'true')
})
