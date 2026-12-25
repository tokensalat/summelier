import { expect, test } from '@playwright/test'
import { enter } from './helpers.ts'

test('Enter runs the input and shows it beside its result', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('2+3')
  await field.press('Enter')

  const entries = page.locator('.screen .entry')
  await expect(entries).toHaveCount(1)
  await expect(entries.first().locator('.in')).toHaveAttribute('aria-label', 'Insert 2+3')
  await expect(page.getByRole('button', { name: 'Insert result 5', exact: true })).toBeVisible()
  await expect(field).toHaveValue('')
})

test('Shift+Enter starts a new line in the input and does not run it', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('2+')
  await field.press('Shift+Enter')
  await field.pressSequentially('3')

  await expect(field).toHaveValue('2+\n3')
  await expect(page.locator('.screen .entry')).toHaveCount(0)
})

test('ArrowUp walks back through past inputs and stops at the oldest', async ({ page }) => {
  await page.goto('/')
  await enter(page, ['1+1', '2+2', '3+3'])
  const field = page.getByLabel('Expression')

  await field.press('ArrowUp')
  await expect(field).toHaveValue('3+3')
  await field.press('ArrowUp')
  await expect(field).toHaveValue('2+2')
  await field.press('ArrowUp')
  await expect(field).toHaveValue('1+1')
  await field.press('ArrowUp')
  await expect(field).toHaveValue('1+1')
})

test('ArrowDown walks forward and returns to the empty input', async ({ page }) => {
  await page.goto('/')
  await enter(page, ['1+1', '2+2', '3+3'])
  const field = page.getByLabel('Expression')
  for (let press = 0; press < 3; press++) await field.press('ArrowUp')

  await field.press('ArrowDown')
  await expect(field).toHaveValue('2+2')
  await field.press('ArrowDown')
  await expect(field).toHaveValue('3+3')
  await field.press('ArrowDown')
  await expect(field).toHaveValue('')
})

test('ArrowDown back from history restores the input that was being typed', async ({ page }) => {
  await page.goto('/')
  await enter(page, ['1+1', '2+2'])
  const field = page.getByLabel('Expression')
  await field.pressSequentially('4+4')

  await field.press('ArrowUp')
  await expect(field).toHaveValue('2+2')
  await field.press('ArrowDown')
  await expect(field).toHaveValue('4+4')
})

test('a failed input shows its error in history, and tapping it recalls the input', async ({
  page,
}) => {
  await page.goto('/')
  await enter(page, ['sqrt('])

  await expect(page.locator('.screen .entry .error')).toContainText('Unexpected end of expression')
  await page.getByRole('button', { name: 'Insert sqrt(', exact: true }).click()
  await expect(page.getByLabel('Expression')).toHaveValue('sqrt(')
})
