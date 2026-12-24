import { expect, test, type Locator, type Page } from '@playwright/test'

const VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
]

// a=1, b=a/4 and 1/4 fit beside their result; the long input and the matrix stress the scroll boxes
const SHORT_INPUTS = ['a=1', 'b=a/4', '1/4']
// twelve big powers: the typed input and its 112-digit result both outrun the panel at either size
const LONG_INPUT = Array.from({ length: 12 }, (_, index) => `${index + 2}^100`).join('+')
const MATRIX_INPUT = '[1,2;3,4]'
const ROW_INDEXES = [0, 1, 2]
const LONG_INDEX = 3
const MATRIX_INDEX = 4

// the 1px border of a coarse-pointer tap area and the entry's own rule are the only slack allowed
const PIXEL_SLACK = 1
const ENTRY_CHROME_PX = 18
const MIN_INPUT_FONT_PX = 19

async function boxOf(locator: Locator) {
  const found = await locator.boundingBox()
  if (!found) throw new Error('no box')
  return found
}

const centreY = (box: { y: number; height: number }) => box.y + box.height / 2

async function enterHistory(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport)
  await page.goto('/')
  const field = page.getByLabel('Expression')
  for (const input of [...SHORT_INPUTS, LONG_INPUT, MATRIX_INPUT]) {
    await field.fill(input)
    await field.press('Enter')
  }
  return page.locator('.screen .entry')
}

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`a short history entry shows its result beside the input on one row at ${size}`, async ({
    page,
  }) => {
    const entries = await enterHistory(page, viewport)

    for (const index of ROW_INDEXES) {
      const entry = entries.nth(index)
      const row = await boxOf(entry)
      const input = await boxOf(entry.locator('.in'))
      const results = await boxOf(entry.locator('.results'))

      expect(results.x, `entry ${index} result sits right of its input`).toBeGreaterThanOrEqual(
        input.x + input.width - PIXEL_SLACK,
      )
      expect(
        Math.abs(centreY(results) - centreY(input)),
        `entry ${index} result is centred on its input`,
      ).toBeLessThanOrEqual(PIXEL_SLACK)
      expect(row.height, `entry ${index} stays one row high`).toBeLessThanOrEqual(
        Math.max(input.height, results.height) + ENTRY_CHROME_PX,
      )
    }
  })

  test(`every history result is right-aligned in its entry at ${size}`, async ({ page }) => {
    const entries = await enterHistory(page, viewport)

    for (const index of [...ROW_INDEXES, LONG_INDEX, MATRIX_INDEX]) {
      const row = await boxOf(entries.nth(index))
      const results = await boxOf(entries.nth(index).locator('.results'))

      expect(
        Math.abs(results.x + results.width - (row.x + row.width)),
        `entry ${index} results end at the entry's right edge`,
      ).toBeLessThanOrEqual(PIXEL_SLACK)
    }
  })

  test(`a long history entry stays inside the panel and scrolls in its own boxes at ${size}`, async ({
    page,
  }) => {
    const entries = await enterHistory(page, viewport)
    const panel = await boxOf(page.locator('.screen'))
    const entry = entries.nth(LONG_INDEX)
    const row = await boxOf(entry)

    expect(row.x + row.width, 'the entry ends inside the panel').toBeLessThanOrEqual(
      panel.x + panel.width + PIXEL_SLACK,
    )
    expect(
      await page.locator('.screen').evaluate((el) => el.scrollWidth <= el.clientWidth),
      'the panel does not scroll sideways',
    ).toBe(true)

    const input = entry.locator('.in')
    expect(await input.evaluate((el) => el.scrollWidth > el.clientWidth), 'the input scrolls').toBe(
      true,
    )
    expect(await input.evaluate((el) => getComputedStyle(el).overflowX)).toMatch(/^(auto|scroll)$/)

    const exact = entry.locator('.results > *').first()
    expect(
      await exact.evaluate((el) => el.scrollWidth > el.clientWidth),
      'the result scrolls',
    ).toBe(true)
    expect(await exact.evaluate((el) => getComputedStyle(el).overflowX)).toMatch(/^(auto|scroll)$/)
  })

  test(`a long exact result pushes the ≈ chip below it, uncut, at ${size}`, async ({ page }) => {
    const entries = await enterHistory(page, viewport)
    const results = entries.nth(LONG_INDEX).locator('.results')
    const exact = await boxOf(results.locator('> :not(.num)').first())
    const chip = results.locator('.num')
    const chipBox = await boxOf(chip)

    expect(
      await chip.evaluate((el) => el.scrollWidth <= el.clientWidth),
      'the chip is not clipped',
    ).toBe(true)
    expect(chipBox.y, 'the chip wraps below the exact result').toBeGreaterThanOrEqual(
      exact.y + exact.height - PIXEL_SLACK,
    )
  })

  test(`a long history entry drops its results under the input at ${size}`, async ({ page }) => {
    const entries = await enterHistory(page, viewport)
    const entry = entries.nth(LONG_INDEX)
    const input = await boxOf(entry.locator('.in'))
    const results = await boxOf(entry.locator('.results'))

    expect(results.y).toBeGreaterThanOrEqual(input.y + input.height - PIXEL_SLACK)
  })

  test(`a matrix history entry stays inside the panel at ${size}`, async ({ page }) => {
    const entries = await enterHistory(page, viewport)
    const panel = await boxOf(page.locator('.screen'))
    const row = await boxOf(entries.nth(MATRIX_INDEX))

    expect(row.x + row.width).toBeLessThanOrEqual(panel.x + panel.width + PIXEL_SLACK)
    expect(row.x).toBeGreaterThanOrEqual(panel.x - PIXEL_SLACK)
  })

  test(`history pieces never scroll vertically, so a swipe over them scrolls the history at ${size}`, async ({
    page,
  }) => {
    const entries = await enterHistory(page, viewport)

    for (const index of [...ROW_INDEXES, LONG_INDEX, MATRIX_INDEX]) {
      const pieces = entries.nth(index).locator('.in, .results > *')
      for (const piece of await pieces.all()) {
        expect(await piece.evaluate((el) => getComputedStyle(el).overflowY)).toMatch(
          /^(hidden|clip)$/,
        )
      }
    }
  })

  test(`the typed input in history is large enough to read at ${size}`, async ({ page }) => {
    const entries = await enterHistory(page, viewport)

    const fontPx = await entries
      .nth(1)
      .locator('.in .katex')
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize))

    expect(fontPx).toBeGreaterThanOrEqual(MIN_INPUT_FONT_PX)
  })
}
