import { expect, test, type Locator, type Page } from '@playwright/test'

const THREE_CURVES = ['f(x) = x^2', 'g(x) = a*sin(x)', 'h(x) = x+b+c']

async function openGraphWith(page: Page, expressions: string[]) {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Graph', exact: true }).click()
  const field = page.getByLabel('Expression')
  for (const expression of expressions) {
    await field.fill(expression)
    await field.press('Enter')
  }
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  expect(box, 'element has a layout box').not.toBeNull()
  return box!
}

async function expectInside(inner: Locator, outer: Locator) {
  const box = await boxOf(inner)
  const frame = await boxOf(outer)
  expect(box.x).toBeGreaterThanOrEqual(frame.x)
  expect(box.y).toBeGreaterThanOrEqual(frame.y)
  expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width)
  expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height)
}

test('on a 360x640 phone the graph fills the panel without scrolling it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await openGraphWith(page, THREE_CURVES)

  const screen = page.locator('.screen')
  const scroll = await screen.evaluate((el) => ({
    height: el.scrollHeight,
    client: el.clientHeight,
  }))
  expect(scroll.height).toBeLessThanOrEqual(scroll.client)

  await expectInside(page.locator('.graph canvas'), screen)
})

test('on a 360x640 phone the curve list is one sideways-scrolling row', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await openGraphWith(page, THREE_CURVES)

  const items = page.locator('.curves li')
  await expect(items).toHaveCount(3)
  const rowTops = await items.evaluateAll((elements) =>
    elements.map((element) => Math.round(element.getBoundingClientRect().top)),
  )
  expect(new Set(rowTops).size).toBe(1)
})

test('on a 360x640 phone the zoom buttons sit inside the canvas', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await openGraphWith(page, THREE_CURVES)

  const canvas = page.locator('.graph canvas')
  const buttons = page.locator('.zoom button')
  await expect(buttons).toHaveCount(3)
  for (const button of await buttons.all()) {
    await expectInside(button, canvas)
  }
})

test('on a 360x640 phone the variable bar is hidden on the graph', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await openGraphWith(page, THREE_CURVES)

  await expect(page.locator('.varbar')).toBeHidden()
})

test('on a 1280x800 desktop the variable bar stays visible on the graph', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openGraphWith(page, THREE_CURVES)

  await expect(page.locator('.varbar')).toBeVisible()
})

test('on a 360x640 phone the idle key hint is hidden on the graph', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await openGraphWith(page, THREE_CURVES)

  await expect(page.locator('.keyhint:not(.active)')).toBeHidden()
})

test('three sliders show two rows and the rest scroll inside the slider list', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openGraphWith(page, THREE_CURVES)

  const sliders = page.locator('.slider')
  await expect(sliders).toHaveCount(3)
  const list = await boxOf(page.locator('.sliders'))
  const row = await boxOf(sliders.first())
  const rowGap = await page
    .locator('.sliders')
    .evaluate((element) => parseFloat(getComputedStyle(element).rowGap) || 0)
  expect(list.height).toBeLessThanOrEqual(2 * row.height + rowGap + 1)

  const overflow = await page
    .locator('.sliders')
    .evaluate((element) => element.scrollHeight > element.clientHeight)
  expect(overflow).toBe(true)
})

test('with no curves the hint sits inside the plot', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openGraphWith(page, [])

  const hint = page.locator('.plot > .soon')
  await expect(hint).toBeVisible()
  await expectInside(hint, page.locator('.plot'))
})

test('a short 390x400 viewport keeps the plot usable and the panel unscrolled', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 400 })
  await openGraphWith(page, THREE_CURVES)

  const screen = page.locator('.screen')
  const scroll = await screen.evaluate((el) => ({
    height: el.scrollHeight,
    client: el.clientHeight,
  }))
  expect(scroll.height).toBeLessThanOrEqual(scroll.client)

  const canvas = await boxOf(page.locator('.graph canvas'))
  expect(canvas.height).toBeGreaterThanOrEqual(80)
})

test.describe('slider rows', () => {
  for (const [name, size] of [
    ['desktop', { width: 1280, height: 800 }],
    ['phone', { width: 360, height: 640 }],
  ] as const) {
    test(`the first two sliders are fully visible on a ${name}`, async ({ page }) => {
      await page.setViewportSize(size)
      await openGraphWith(page, THREE_CURVES)

      const list = page.locator('.sliders')
      const sliders = page.locator('.slider')
      await expect(sliders).toHaveCount(3)
      for (const index of [0, 1]) {
        await expectInside(sliders.nth(index), list)
        await expectInside(sliders.nth(index), page.locator('.screen'))
      }
    })
  }
})

test('under a short viewport the zoom buttons step aside from the curve remove buttons', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 400 })
  await openGraphWith(page, THREE_CURVES)

  await expect(page.locator('.zoom')).toBeHidden()
  const plot = page.locator('.plot')
  for (const remove of await page.locator('.curves .chip.del').all()) {
    await expectInside(remove, plot)
  }
})
