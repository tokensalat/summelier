import { expect, test } from '@playwright/test'
import { chooseTab, enter } from './helpers.ts'

test('turning off Show hints hides the hint line, and it stays off after a reload', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('.keyhint')).toBeVisible()

  await chooseTab(page, 'Settings')
  const hints = page.getByRole('checkbox', { name: /^Show hints/ })
  await hints.uncheck()
  await chooseTab(page, 'Calc')
  await expect(page.locator('.keyhint')).toHaveCount(0)

  await page.reload()
  await chooseTab(page, 'Settings')
  await expect(hints).not.toBeChecked()
  await chooseTab(page, 'Calc')
  await expect(page.locator('.keyhint')).toHaveCount(0)
})

test('the form chosen for a variable chip is what a tap inserts, and it survives a reload', async ({
  page,
}) => {
  await page.goto('/')
  await enter(page, ['x = 2+4'])
  const field = page.getByLabel('Expression')

  await chooseTab(page, 'Settings')
  await page.getByLabel(/^Paste a variable as/).selectOption('def')
  await chooseTab(page, 'Calc')
  await page.getByRole('button', { name: /^Insert x,/ }).click()
  await expect(field).toHaveValue('x = 2 + 4')

  await page.reload()
  await chooseTab(page, 'Settings')
  await expect(page.getByLabel(/^Paste a variable as/)).toHaveValue('def')
})
