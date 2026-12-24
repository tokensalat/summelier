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

const SIX_LINES = ['x', '+1', '+2', '+3', '+4', '+5'].join('\n')
const TIGHT_SIZES = {
  'phone 360x640': { width: 360, height: 640 },
  'short phone 390x400': { width: 390, height: 400 },
  'landscape phone 844x390': { width: 844, height: 390 },
} as const

type Box = { x: number; y: number; width: number; height: number }

const intersects = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const isInside = (inner: Box, outer: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

// the plot's overlays, as the page lays them out right now (only visible ones)
async function visibleOverlays(page: Page): Promise<Record<string, Box>> {
  const candidates: Record<string, Locator> = {
    curves: page.locator('.curves'),
    zoom: page.locator('.zoom'),
    message: page.locator('.plot > .bad, .plot > .soon'),
  }
  const overlays: Record<string, Box> = {}
  for (const [name, locator] of Object.entries(candidates)) {
    if (await locator.isVisible()) overlays[name] = await boxOf(locator)
  }
  return overlays
}

// the prompt text and the pending leader hint are the only things that change between the cases
async function openTightGraph(page: Page, size: { width: number; height: number }, prompt: string) {
  await page.setViewportSize(size)
  await openGraphWith(page, THREE_CURVES)
  await page.getByLabel('Expression').fill(prompt)
  await page.getByLabel('Expression').pressSequentially(',,')
  await expect(page.locator('.keyhint.active')).toBeVisible()
}

async function expectTightLayoutHolds(page: Page) {
  const screen = page.locator('.screen')
  const scroll = await screen.evaluate((el) => ({
    height: el.scrollHeight,
    client: el.clientHeight,
  }))
  expect(scroll.height).toBeLessThanOrEqual(scroll.client)

  const plot = await boxOf(page.locator('.plot'))
  const sliders = await boxOf(page.locator('.sliders'))
  expect(plot.y + plot.height).toBeLessThanOrEqual(sliders.y)
  await expectInside(page.locator('.slider').first(), page.locator('.sliders'))

  const overlays = await visibleOverlays(page)
  for (const box of Object.values(overlays)) expect(isInside(box, plot)).toBe(true)
  const names = Object.keys(overlays)
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      expect(
        intersects(overlays[names[i]], overlays[names[j]]),
        `${names[i]} and ${names[j]} overlap`,
      ).toBe(false)
    }
  }
}

for (const [name, size] of Object.entries(TIGHT_SIZES)) {
  test(`at ${name} with a one-line prompt and the hint pending the overlays stay apart`, async ({
    page,
  }) => {
    // known limit: below 360x640 the plot floor and one slider row do not fit beside the pending hint
    test.fixme(
      name !== 'phone 360x640',
      'cannot fit the plot floor, overlays and sliders beside the pending hint',
    )
    await openTightGraph(page, size, 'x')
    await expectTightLayoutHolds(page)
  })

  test(`at ${name} an error sits at the bottom of the plot above the overlays`, async ({
    page,
  }) => {
    await page.setViewportSize(size)
    await openGraphWith(page, [...THREE_CURVES, 'f(x) = ('])

    const message = page.locator('.plot > .bad')
    await expect(message).toBeVisible()
    const plot = await boxOf(page.locator('.plot'))
    const box = await boxOf(message)
    expect(plot.y + plot.height - (box.y + box.height)).toBeLessThanOrEqual(16)
    await expect(message).toHaveCSS('pointer-events', 'none')

    const messageZ = await message.evaluate((el) => Number(getComputedStyle(el).zIndex))
    const curvesZ = await page
      .locator('.curves')
      .evaluate((el) => Number(getComputedStyle(el).zIndex))
    expect(messageZ).toBeGreaterThan(curvesZ)
  })
}

test('at 360x640 a long curve list spans most of the plot, leaving the zoom group its corner', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await openGraphWith(page, [...THREE_CURVES, 'k(x) = x', 'm(x) = x^3'])

  const curves = page.locator('.curves')
  const overflowing = await curves.evaluate((el) => el.scrollWidth > el.clientWidth)
  expect(overflowing).toBe(true)
  const row = await boxOf(curves)
  const plot = await boxOf(page.locator('.plot'))
  expect(row.width).toBeGreaterThan(plot.width * 0.8)
})

test.fixme('at 360x640 with a six-line prompt and the hint pending the overlays stay apart', async ({
  page,
}) => {
  // known limit: the six-line prompt plus the pending hint clips the slider row out of the panel
  await openTightGraph(page, { width: 360, height: 640 }, SIX_LINES)
  await expectTightLayoutHolds(page)
})

test('range inputs pan vertically so a vertical swipe scrolls the panel', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openGraphWith(page, THREE_CURVES)

  await expect(page.locator('.graph .slider input').first()).toHaveCSS('touch-action', 'pan-y')
})

for (const [state, expressions] of [
  ['empty', []],
  ['error', [...THREE_CURVES, 'f(x) = (']],
] as const) {
  test(`at 360x640 the ${state} message does not overlap the zoom buttons`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    await openGraphWith(page, [...expressions])

    const message = page.locator('.plot > .bad, .plot > .soon')
    await expect(message).toBeVisible()
    const messageBox = await boxOf(message)
    for (const button of await page.locator('.zoom button').all()) {
      expect(intersects(messageBox, await boxOf(button)), 'message overlaps a zoom button').toBe(
        false,
      )
    }
  })
}
