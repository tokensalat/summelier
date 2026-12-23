import { expect, test, type Locator } from '@playwright/test'

// Mobile keyboards rewrite math input unless the field says not to.
const TEXT_FIELD_ATTRIBUTES = {
  autocorrect: 'off',
  autocapitalize: 'off',
  spellcheck: 'false',
  autocomplete: 'off',
} as const

async function expectSymbolSafe(field: Locator) {
  for (const [name, value] of Object.entries(TEXT_FIELD_ATTRIBUTES)) {
    await expect(field, `${name} is ${value}`).toHaveAttribute(name, value)
  }
}

test('the expression field keeps the full text keyboard and says Go', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')

  await expectSymbolSafe(field)
  await expect(field).toHaveAttribute('enterkeyhint', 'go')
  await expect(field, 'no inputmode, so letters and symbols stay available').not.toHaveAttribute(
    'inputmode',
  )
})

test('the leader and command key inputs in Settings do not rewrite symbols', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Settings' }).click()

  await expectSymbolSafe(page.getByRole('textbox', { name: /^Leader/ }))
  const commandKeys = page.getByLabel(/^Key for /)
  await expect(commandKeys).toHaveCount(4)
  for (const key of await commandKeys.all()) {
    await expectSymbolSafe(key)
  }
})

test('the history search field does not rewrite symbols', async ({ page }) => {
  await page.goto('/')
  test.skip(
    !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)),
    'the history finder is opened from the touch key row',
  )

  await page.getByRole('button', { name: 'Search history' }).tap()
  const search = page.getByRole('textbox', { name: 'Search history' })
  await expect(search).toBeVisible()

  await expectSymbolSafe(search)
  await expect(search).toHaveAttribute('enterkeyhint', 'go')
})
