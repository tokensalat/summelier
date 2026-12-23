import { expect, test, type Page } from '@playwright/test'

// Chromium's CDP drives an Android-style composition: the composed word stays uncommitted in the field
async function composeAfter(page: Page, typed: string, composed: string) {
  const field = page.getByLabel('Expression')
  await field.focus()
  await field.pressSequentially(typed)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', {
    text: composed,
    selectionStart: composed.length,
    selectionEnd: composed.length,
  })
  await expect(field).toHaveValue(typed + composed)
  return cdp
}

// the CDP composition runs only in Chromium, so the mobile project is the Chromium one with touch
test.beforeEach(({ browserName, isMobile }) => {
  test.skip(
    browserName !== 'chromium' || !isMobile,
    'IME composition is driven through Chromium CDP',
  )
})

test('a key tapped while text is composing goes in after it, and Enter runs what is shown', async ({
  page,
}) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  const cdp = await composeAfter(page, '1+', '4')

  await page.getByRole('button', { name: 'Variable x' }).tap()
  await expect(field).toHaveValue('1+4x')
  await expect(field).toBeFocused()

  await cdp.send('Input.insertText', { text: '2' })
  await expect(field).toHaveValue('1+4x2')
  await field.press('Enter')
  await expect(page.locator('.entry')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Insert 1+4x2', exact: true })).toBeVisible()
})

test('a variable chip tapped while text is composing goes in after it, once', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('ab = 5')
  await field.press('Enter')
  const cdp = await composeAfter(page, '1+', '4')

  await page.getByRole('button', { name: /^Insert ab,/ }).tap()
  await expect(field).toHaveValue('1+4ab')

  await cdp.send('Input.insertText', { text: '2' })
  await expect(field).toHaveValue('1+4ab2')
  await field.press('Enter')
  await expect(page.getByRole('button', { name: 'Insert 1+4ab2', exact: true })).toBeVisible()
})

test('a history entry tapped while text is composing goes in after it, once', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('2+3')
  await field.press('Enter')
  const cdp = await composeAfter(page, '1+', '4')

  await page.getByRole('button', { name: 'Insert 2+3' }).tap()
  await expect(field).toHaveValue('1+4*(2+3)')

  await cdp.send('Input.insertText', { text: '2' })
  await expect(field).toHaveValue('1+4*(2+3)2')
  await field.press('Enter')
  await expect(page.getByRole('button', { name: 'Insert 1+4*(2+3)2', exact: true })).toBeVisible()
})
