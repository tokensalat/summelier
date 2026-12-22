import { expect, test } from '@playwright/test'

test('a tapped math key inserts at the caret and keeps the input focused', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'the key row only shows on touch screens')
  await page.goto('/')

  const field = page.getByLabel('Expression')
  await page.getByRole('button', { name: 'Square root' }).tap()
  await expect(field).toHaveValue('sqrt()')

  await page.getByRole('button', { name: 'Variable x' }).tap()
  await expect(field).toHaveValue('sqrt(x)')
  await expect(field).toBeFocused()
})
