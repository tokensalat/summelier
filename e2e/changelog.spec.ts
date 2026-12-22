import { expect, test } from '@playwright/test'

test('changelog entry headings link to their pull request', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Docs' }).click()

  const firstPrLink = page.locator('.changelog h4 a').first()
  await expect(firstPrLink).toHaveAttribute('href', /\/pull\/\d+$/)
  await expect(firstPrLink).toHaveText(/^#\d+$/)
})
