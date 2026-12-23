import { expect, test, type Page } from '@playwright/test'

const coarse = (page: Page) => page.evaluate(() => matchMedia('(pointer: coarse)').matches)

// the suggestions are chips; tapping one is the touch path, clicking it the mouse path
async function choose(page: Page, name: string) {
  const option = page.getByRole('option', { name, exact: true })
  if (await coarse(page)) await option.tap()
  else await option.click()
}

test('tapping a suggested function inserts its name and bracket, and keeps the field focused', async ({
  page,
}) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('1+sq')
  await expect(page.getByRole('listbox', { name: 'Name suggestions' })).toBeVisible()

  await choose(page, 'sqrt()')

  await expect(field).toHaveValue('1+sqrt(')
  await expect(field).toBeFocused()
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(7)
})

test('Tab accepts the first suggestion and keeps focus in the field', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('sq')

  await field.press('Tab')

  await expect(field).toHaveValue('sqrt(')
  await expect(field).toBeFocused()
})

test('Escape hides the suggestions until the name changes', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  const list = page.getByRole('listbox', { name: 'Name suggestions' })
  await field.fill('sq')
  await expect(list).toBeVisible()

  await field.press('Escape')
  await expect(list).toBeHidden()

  await field.pressSequentially('r')
  await expect(list).toBeVisible()
})

test('Enter submits while suggestions show, and accepts one only after an arrow chose it', async ({
  page,
}) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  const entries = page.locator('.entry')
  await field.fill('2+3')
  await field.press('Enter')
  await expect(entries).toHaveCount(1)

  await field.fill('an')
  await expect(page.getByRole('option', { name: 'ans', exact: true })).toBeVisible()
  await field.press('Enter')
  await expect(entries).toHaveCount(2)
  await expect(field).toHaveValue('')

  await field.fill('sq')
  await field.press('ArrowDown')
  await field.press('Enter')
  await expect(field).toHaveValue('sqrt(')
  await expect(entries).toHaveCount(2)
})

test('Up still browses earlier inputs when no suggestion shows', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('2+3')
  await field.press('Enter')

  await field.press('ArrowUp')

  await expect(field).toHaveValue('2+3')
})

test('the Graph tab offers function names but no units', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Graph' }).click()
  const field = page.getByLabel('Expression')

  await field.fill('si')
  await expect(page.getByRole('option', { name: 'sin()', exact: true })).toBeVisible()

  await field.fill('de')
  await expect(page.getByRole('listbox', { name: 'Name suggestions' })).toBeHidden()
})
