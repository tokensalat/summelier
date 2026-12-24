import { expect, test, type Locator, type Page } from '@playwright/test'

const VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 390, height: 400 },
]

async function openCalc(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport)
  await page.goto('/')
  return page.getByLabel('Expression')
}

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`a typed input shows its result inside the screen at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill('2+3*4')

    const preview = page.locator('.preview')
    await expect(preview).toContainText('14')

    const screenBox = await page.locator('.screen').boundingBox()
    const previewBox = await preview.boundingBox()
    if (!screenBox || !previewBox) throw new Error('screen or preview has no box')
    expect(previewBox.y).toBeGreaterThanOrEqual(screenBox.y)
    expect(previewBox.y + previewBox.height).toBeLessThanOrEqual(screenBox.y + screenBox.height)
  })

  test(`a typed input leaves the history unchanged at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill('1+1')
    await field.press('Enter')
    const entries = page.locator('.screen .entry')
    const before = await entries.allTextContents()

    await field.fill('2+3*4')
    await expect(page.locator('.preview')).toContainText('14')

    await expect(entries).toHaveText(before)
  })

  test(`Enter clears the result at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill('2+3*4')
    await expect(page.locator('.preview')).toContainText('14')

    await field.press('Enter')

    await expect(page.locator('.preview')).toHaveCount(0)
  })

  test(`a shown result does not scroll the page at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill('2+3*4')
    await expect(page.locator('.preview')).toContainText('14')

    const scroll = await page.evaluate(() => ({
      pageScrollable: document.documentElement.scrollHeight > document.documentElement.clientHeight,
      windowY: window.scrollY,
    }))
    expect(scroll.pageScrollable).toBe(false)
    expect(scroll.windowY).toBe(0)
  })
}

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`a result stays on the panel's bottom edge while scrolled up at ${size}`, async ({
    page,
  }) => {
    const field = await openCalc(page, viewport)
    for (let n = 1; n <= 14; n++) {
      await field.fill(`${n}+${n}`)
      await field.press('Enter')
    }
    await field.fill('2+3*4')
    await expect(page.locator('.preview')).toContainText('14')
    await page.locator('.screen').evaluate((el) => {
      el.scrollTop = 0
    })

    const screenBox = await page.locator('.screen').boundingBox()
    const previewBox = await page.locator('.preview').boundingBox()
    if (!screenBox || !previewBox) throw new Error('screen or preview has no box')
    // the 1px border sits outside the panel's padding box, where the result belongs
    const panelBottom = screenBox.y + screenBox.height - 1
    expect(Math.abs(previewBox.y + previewBox.height - panelBottom)).toBeLessThanOrEqual(1)
  })
}

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`a result under a short history stays below it inside the panel at ${size}`, async ({
    page,
  }) => {
    const field = await openCalc(page, viewport)
    await field.fill('1+1')
    await field.press('Enter')
    await field.fill('2+3*4')
    await expect(page.locator('.preview')).toContainText('14')

    const entryBox = await page.locator('.screen .entry').last().boundingBox()
    const screenBox = await page.locator('.screen').boundingBox()
    const previewBox = await page.locator('.preview').boundingBox()
    if (!entryBox || !screenBox || !previewBox) throw new Error('no box')
    expect(previewBox.y).toBeGreaterThanOrEqual(entryBox.y + entryBox.height)
    expect(previewBox.y + previewBox.height).toBeLessThanOrEqual(screenBox.y + screenBox.height)
  })
}

async function boxOf(locator: Locator) {
  const found = await locator.boundingBox()
  if (!found) throw new Error('no box')
  return found
}

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`a typed input is typeset on the left of its result, on one row at ${size}`, async ({
    page,
  }) => {
    const field = await openCalc(page, viewport)
    await field.fill('2+3*4')
    await expect(page.locator('.preview .results')).toContainText('14')

    const input = await boxOf(page.locator('.preview .in'))
    const results = await boxOf(page.locator('.preview .results'))
    expect(results.x).toBeGreaterThanOrEqual(input.x + input.width - 1)
    expect(
      Math.abs(results.y + results.height / 2 - (input.y + input.height / 2)),
    ).toBeLessThanOrEqual(2)
  })

  test(`a typed result sits flush against the right edge of the bar at ${size}`, async ({
    page,
  }) => {
    const field = await openCalc(page, viewport)
    await field.fill('2+3*4')
    await expect(page.locator('.preview .results')).toContainText('14')

    const edges = await page.locator('.preview').evaluate((bar) => {
      const padding = parseFloat(getComputedStyle(bar).paddingRight)
      const rightEdge = bar.getBoundingClientRect().right - padding
      return { gap: rightEdge - bar.querySelector('.results')!.getBoundingClientRect().right }
    })
    expect(Math.abs(edges.gap)).toBeLessThanOrEqual(1)
  })

  test(`an assignment and an equation show only the typed input at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    for (const input of ['a = 1', 'x^2=4']) {
      await field.fill(input)
      await expect(page.locator('.preview .in .katex')).toHaveCount(1)
      await expect(page.locator('.preview .results')).toHaveCount(0)
    }
  })

  test(`a root divided by a number renders its result at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill('sqrt(8)/2')

    await expect(page.locator('.preview .results .katex')).toHaveCount(1)
  })

  test(`a wide result scrolls sideways inside its own box at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill(Array.from({ length: 12 }, (_, index) => `${index + 2}^100`).join('+'))
    await expect(page.locator('.preview .results')).toBeVisible()

    const boxes = await page.locator('.preview').evaluate((bar) => {
      const pieces = [...bar.querySelectorAll('.in, .results > *')] as HTMLElement[]
      return pieces.map((piece) => ({
        overflowsSideways: piece.scrollWidth > piece.clientWidth,
        overflowsDown: piece.scrollHeight > piece.clientHeight + 1,
      }))
    })
    expect(boxes.some((box) => box.overflowsSideways)).toBe(true)
    expect(boxes.some((box) => box.overflowsDown)).toBe(false)
  })

  test(`a shown numeric result is faint, not a mint chip at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill('sqrt(8)/2')
    await expect(page.locator('.preview .num')).toBeVisible()

    const background = await page
      .locator('.preview .num')
      .evaluate((chip) => getComputedStyle(chip).backgroundColor)
    expect(background).toBe('rgba(0, 0, 0, 0)')
  })

  test(`a typed bar is no taller than a history row at ${size}`, async ({ page }) => {
    const field = await openCalc(page, viewport)
    await field.fill('1+1')
    await field.press('Enter')
    await field.fill('2+3*4')
    await expect(page.locator('.preview')).toContainText('14')

    const entry = await boxOf(page.locator('.screen .entry').last())
    const bar = await boxOf(page.locator('.preview'))
    expect(bar.height).toBeLessThanOrEqual(entry.height)
  })

  test(`a typed input in the bar is not widened to a 44px tap target at ${size}`, async ({
    page,
  }) => {
    const field = await openCalc(page, viewport)
    await field.fill('4/2')
    await expect(page.locator('.preview .in')).toBeVisible()

    const input = await boxOf(page.locator('.preview .in'))
    expect(input.width).toBeLessThan(44)
  })
}
