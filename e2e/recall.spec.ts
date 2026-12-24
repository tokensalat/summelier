import { expect, test } from '@playwright/test'

// a mouse drag over a result selects its text and must not insert it
test('a mouse drag over a result selects it without inserting', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'mouse only')
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('2+3')
  await field.press('Enter')

  const numeric = page.getByRole('button', { name: 'Insert result 5', exact: true })
  const box = await numeric.boundingBox()
  if (!box) throw new Error('no box for the numeric result')
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + 2, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 2, y, { steps: 5 })
  await page.mouse.up()

  await expect(field).toHaveValue('')
})

// a touch tap inserts the input line and keeps focus in the field, so the soft keyboard stays open
test('a touch tap inserts a past input and keeps the field focused', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'touch only')
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('2+3')
  await field.press('Enter')

  await page.getByRole('button', { name: 'Insert 2+3', exact: true }).tap()

  await expect(field).toHaveValue('2+3')
  await expect(field).toBeFocused()
})

// a plain mouse click still inserts, so the drag guard does not swallow taps
test('a mouse click inserts a result', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'mouse only')
  await page.goto('/')
  const field = page.getByLabel('Expression')
  await field.fill('2+3')
  await field.press('Enter')

  await page.getByRole('button', { name: 'Insert result 5', exact: true }).click()

  await expect(field).toHaveValue('5')
})
