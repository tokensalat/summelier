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

test('a key tapped while the history finder is open edits its query, not the expression', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'the key row only shows on touch screens')
  await page.goto('/')

  const search = page.getByRole('textbox', { name: 'Search history' })
  await page.getByRole('button', { name: 'Search history' }).tap()
  await expect(search).toBeFocused()

  await page.getByRole('button', { name: 'Square root' }).tap()
  await expect(search).toHaveValue('sqrt()')
  await expect(search).toBeFocused()
  await expect(search).toHaveJSProperty('selectionStart', 5)
  await expect(page.getByLabel('Expression')).toHaveValue('')
  await expect(search).toBeVisible()
})

test('a key tapped after a typed leader is text, not the command the leader started', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'the key row only shows on touch screens')
  await page.goto('/')

  const field = page.getByLabel('Expression')
  await field.click()
  await page.keyboard.type(',,')
  await page.getByRole('button', { name: 'Open parenthesis' }).tap()
  await page.keyboard.type('c')
  await expect(field).toHaveValue('(c')
})
