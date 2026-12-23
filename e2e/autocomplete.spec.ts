import { expect, test, type Locator, type Page } from '@playwright/test'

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

test('a word still being composed by an Android keyboard shows its suggestions, and accepting it keeps the field in step', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'IME composition is driven through Chromium CDP')
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.focus()
  const cdp = await page.context().newCDPSession(page)

  await cdp.send('Input.imeSetComposition', { text: 'sq', selectionStart: 2, selectionEnd: 2 })
  await expect(page.getByRole('option', { name: 'sqrt()', exact: true })).toBeVisible()

  await cdp.send('Input.insertText', { text: 'sq' })
  await expect(field).toHaveValue('sq')
  await field.press('Tab')
  await expect(field).toHaveValue('sqrt(')
  await field.pressSequentially('2')
  await expect(field).toHaveValue('sqrt(2')
})

test('after a submit, the same name shows its suggestions again', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  const list = page.getByRole('listbox', { name: 'Name suggestions' })
  await field.fill('sq')
  await field.press('Escape')
  await expect(list).toBeHidden()

  await field.press('Enter')
  await expect(field).toHaveValue('')
  await field.pressSequentially('sq')

  await expect(list).toBeVisible()
})

test('a history recall shows no suggestions until the user types', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  const list = page.getByRole('listbox', { name: 'Name suggestions' })
  await field.fill('1+sq')
  await field.press('Enter')
  await field.fill('')

  await field.press('ArrowUp')
  await expect(field).toHaveValue('1+sq')
  await expect(list).toBeHidden()

  await field.pressSequentially('r')
  await expect(page.getByRole('option', { name: 'sqrt()', exact: true })).toBeVisible()
})

test('Down and Up choose a suggestion while Left and Right move the caret', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('si')
  const sin = page.getByRole('option', { name: 'sin()', exact: true })
  const sinh = page.getByRole('option', { name: 'sinh()', exact: true })
  await expect(sin).toBeVisible()

  await field.press('ArrowDown')
  await expect(sin).toHaveAttribute('aria-selected', 'true')
  await field.press('ArrowDown')
  await expect(sinh).toHaveAttribute('aria-selected', 'true')
  await field.press('ArrowUp')
  await expect(sin).toHaveAttribute('aria-selected', 'true')

  await field.press('ArrowLeft')
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(1)
})

test('the suggestions stay in one row that scrolls sideways to the chosen chip', async ({
  page,
}) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  for (const word of ['one', 'two', 'three', 'four', 'five']) {
    await field.fill(`abundant_${word} = 1`)
    await field.press('Enter')
  }
  await field.fill('ab')
  const list = page.getByRole('listbox', { name: 'Name suggestions' })
  const options = page.getByRole('option')
  await expect(options).toHaveCount(5)

  const tops = await options.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
  expect(new Set(tops.map(Math.round)).size, 'every chip sits in one row').toBe(1)
  expect(await list.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto')

  for (let n = 0; n < 5; n++) await field.press('ArrowDown')
  const last = await boxOf(options.last())
  const row = await boxOf(list)
  expect(last.x + last.width, 'the chosen chip is scrolled into view').toBeLessThanOrEqual(
    row.x + row.width + 1,
  )
})

test('a long name is cut with an ellipsis inside its chip', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('averyveryverylongvariablenamethatgoesonandonandon = 1')
  await field.press('Enter')
  await field.fill('aver')

  const chip = page.getByRole('option', { name: /^averyvery/ })
  await expect(chip).toBeVisible()
  const label = await chip.evaluate((el) => {
    const text = el.firstElementChild ?? el
    return getComputedStyle(text).textOverflow
  })
  expect(label).toBe('ellipsis')
  const row = await boxOf(page.getByRole('listbox', { name: 'Name suggestions' }))
  const box = await boxOf(chip)
  expect(box.x + box.width).toBeLessThanOrEqual(row.x + row.width + 1)
})

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('element has no bounding box')
  return box
}

test('Tab on an exact match inserts it once, and the list closes', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  const list = page.getByRole('listbox', { name: 'Name suggestions' })
  await field.fill('abc = 1')
  await field.press('Enter')
  await field.fill('abcd = 2')
  await field.press('Enter')

  await field.fill('abc')
  await expect(list).toBeVisible()
  await field.press('Tab')
  await expect(field).toHaveValue('abc')
  await expect(list).toBeHidden()
  await expect(field).toBeFocused()
})

test('min is offered as the function and as the unit, one chip each', async ({ page }) => {
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('min')

  await expect(page.getByRole('option', { name: 'min()', exact: true })).toBeVisible()
  await expect(page.getByRole('option', { name: 'min', exact: true })).toBeVisible()
  await expect(page.getByRole('option')).toHaveCount(2)
})
