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

test('the key row fits a 360 pixel phone in two rows of tap-sized keys, x first on row two', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'the key row only shows on touch screens')
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/')

  const row = page.locator('.keyrow')
  expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)

  const buttons = await row.locator('button').evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect()
      return {
        label: el.getAttribute('aria-label'),
        top: Math.round(box.top),
        width: box.width,
        height: box.height,
      }
    }),
  )
  expect(new Set(buttons.map((b) => b.top)).size).toBe(2)
  for (const b of buttons) {
    expect(b.width, b.label ?? '').toBeGreaterThanOrEqual(44)
    expect(b.height, b.label ?? '').toBeGreaterThanOrEqual(44)
  }
  const secondRow = buttons.find((b) => b.top !== buttons[0].top)
  expect(secondRow?.label).toBe('Variable x')
})

test('the Search history button shows a magnifier icon, not a text glyph', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'the key row only shows on touch screens')
  await page.goto('/')

  const icon = page.getByRole('button', { name: 'Search history' }).locator('svg')
  await expect(icon).toBeVisible()
  const box = await icon.boundingBox()
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(12)
})
