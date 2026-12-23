import { expect, test, type Locator, type Page } from '@playwright/test'

// A soft keyboard leaves a short visible area; the finder must fit inside it.
const SHORT_VIEWPORT = { width: 390, height: 360 }
const HISTORY_SIZE = 10

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('element has no bounding box')
  return box
}

test('the history finder stays inside a short viewport and every match can be tapped', async ({
  page,
}) => {
  await page.setViewportSize(SHORT_VIEWPORT)
  await page.goto('/')
  test.skip(
    !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)),
    'coarse pointers only',
  )

  const field = page.getByLabel('Expression')
  for (let n = 1; n <= HISTORY_SIZE; n++) {
    await field.fill(`${n}+${n}`)
    await field.press('Enter')
  }

  await page.getByRole('button', { name: 'Search history' }).tap()
  const finder = page.locator('.finder')
  await expect(finder).toBeVisible()

  const finderBox = await boxOf(finder)
  expect(finderBox.y, 'finder top stays in the viewport').toBeGreaterThanOrEqual(0)
  expect(finderBox.y + finderBox.height, 'finder bottom stays in the viewport').toBeLessThanOrEqual(
    SHORT_VIEWPORT.height,
  )

  const matches = page.locator('.matches')
  const overflow = await matches.evaluate((element) => ({
    overflows: element.scrollHeight > element.clientHeight,
    overflowY: getComputedStyle(element).overflowY,
  }))
  expect(
    !overflow.overflows || overflow.overflowY === 'auto' || overflow.overflowY === 'scroll',
    'rows that overflow the list can be scrolled to',
  ).toBe(true)

  const lastRow = page.locator('.matches li').last()
  const expression = await lastRow.locator('code').innerText()
  await lastRow.scrollIntoViewIfNeeded()
  const rowBox = await boxOf(lastRow)
  expect(rowBox.y, 'last match top is reachable').toBeGreaterThanOrEqual(0)
  expect(rowBox.y + rowBox.height, 'last match bottom is reachable').toBeLessThanOrEqual(
    SHORT_VIEWPORT.height,
  )

  await lastRow.tap()
  await expect(finder).toBeHidden()
  await expect(field).toHaveValue(expression)
})

// scrollIntoView can leave a sub-pixel gap at the edge, so bounds get a pixel of slack
const EDGE_SLACK = 1

async function expectSelectedRowInsideList(page: Page) {
  const list = await boxOf(page.locator('.matches'))
  const row = await boxOf(page.locator('.matches li[aria-selected="true"]'))
  expect(row.y, 'selected match top is inside the list').toBeGreaterThanOrEqual(list.y - EDGE_SLACK)
  expect(row.y + row.height, 'selected match bottom is inside the list').toBeLessThanOrEqual(
    list.y + list.height + EDGE_SLACK,
  )
}

test('the selected match scrolls into view when the finder opens and as the selection moves', async ({
  page,
}) => {
  await page.setViewportSize(SHORT_VIEWPORT)
  await page.goto('/')
  test.skip(
    !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)),
    'coarse pointers only',
  )

  const field = page.getByLabel('Expression')
  for (let n = 1; n <= HISTORY_SIZE; n++) {
    await field.fill(`${n}+${n}`)
    await field.press('Enter')
  }

  await page.getByRole('button', { name: 'Search history' }).tap()
  await expect(page.locator('.finder')).toBeVisible()
  await expectSelectedRowInsideList(page)

  const search = page.getByRole('textbox', { name: 'Search history' })
  for (let press = 0; press < 4; press++) {
    await search.press('ArrowUp')
    await expectSelectedRowInsideList(page)
  }
})
