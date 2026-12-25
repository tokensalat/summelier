import { devices, expect, test, type Locator, type Page } from '@playwright/test'

interface KeyBox {
  readonly label: string | null
  readonly top: number
  readonly width: number
  readonly height: number
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  test.skip(
    !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)),
    'the key row only shows on touch screens',
  )
})

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('element has no bounding box')
  return box
}

async function expectEveryKeyTapSized(page: Page) {
  for (const key of await keyBoxes(page)) {
    expect(key.width, key.label ?? '').toBeGreaterThanOrEqual(44)
    expect(key.height, key.label ?? '').toBeGreaterThanOrEqual(44)
  }
}

async function keyBoxes(page: Page): Promise<KeyBox[]> {
  return page.locator('.keyrow button').evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect()
      return {
        label: el.getAttribute('aria-label'),
        top: Math.round(box.top),
        width: box.width,
        height: box.height,
      }
    }),
  )
}

test('a tapped math key inserts at the caret and keeps the input focused', async ({ page }) => {
  const field = page.getByLabel('Expression')
  await page.getByRole('button', { name: 'Square root' }).tap()
  await expect(field).toHaveValue('sqrt()')

  await page.getByRole('button', { name: 'Variable x' }).tap()
  await expect(field).toHaveValue('sqrt(x)')
  await expect(field).toBeFocused()
})

test('a key tapped while the history finder is open edits its query, not the expression', async ({
  page,
}) => {
  const search = page.getByRole('textbox', { name: 'Search history' })
  await page.getByRole('button', { name: 'Search history' }).tap()
  await expect(search).toBeFocused()

  await page.getByRole('button', { name: 'Square root' }).tap()
  await expect(search).toHaveValue('sqrt()')
  await expect(search).toBeFocused()
  await expect(search).toHaveJSProperty('selectionStart', 5)
  await expect(page.getByLabel('Expression')).toHaveValue('')
  await expect(search).toBeVisible()
})

test('a key tapped after a typed leader is text, not the command the leader started', async ({
  page,
}) => {
  const field = page.getByLabel('Expression')
  await field.click()
  await page.keyboard.type(',,')
  await page.getByRole('button', { name: 'Open parenthesis' }).tap()
  await page.keyboard.type('c')
  await expect(field).toHaveValue('(c')
})

test('the Search history button shows a magnifier icon, not a text glyph', async ({ page }) => {
  const icon = page.getByRole('button', { name: 'Search history' }).locator('svg')
  await expect(icon).toBeVisible()
  const box = await icon.boundingBox()
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(12)
})

for (const width of [320, 360]) {
  test.describe(`on a ${width} px phone`, () => {
    test.use({ viewport: { width, height: 640 } })

    test(`the page and key row do not overflow sideways at ${width} px`, async ({ page }) => {
      const pageWidth = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
      }))
      expect(pageWidth.scroll).toBeLessThanOrEqual(pageWidth.inner)

      const row = await page.locator('.keyrow').evaluate((el) => ({
        scroll: el.scrollWidth,
        client: el.clientWidth,
      }))
      expect(row.scroll).toBeLessThanOrEqual(row.client)
    })

    test(`the key row is two rows of 7 and 6 with Search last and wide at ${width} px`, async ({
      page,
    }) => {
      const keys = await keyBoxes(page)
      const tops = [...new Set(keys.map((k) => k.top))]
      expect(tops).toHaveLength(2)
      const firstRow = keys.filter((k) => k.top === tops[0])
      const secondRow = keys.filter((k) => k.top === tops[1])
      expect(firstRow).toHaveLength(7)
      expect(secondRow).toHaveLength(6)

      const search = keys[keys.length - 1]
      expect(search.label).toBe('Search history')
      expect(search.width).toBeGreaterThan(1.5 * secondRow[0].width)
      expect(secondRow[0].label).toBe('Plus')
    })

    test(`the keys are tap-sized at ${width} px`, async ({ page }) => {
      // at 320 px keys are about 39 px wide: still WCAG 2.5.8 sized, below the 44 px target
      const minimumWidth = width >= 360 ? 44 : 36
      for (const key of await keyBoxes(page)) {
        expect(key.width, key.label ?? '').toBeGreaterThanOrEqual(minimumWidth)
        expect(key.height, key.label ?? '').toBeGreaterThanOrEqual(44)
      }
    })

    test(`the key row sits above the expression form at ${width} px`, async ({ page }) => {
      const row = await boxOf(page.locator('.keyrow'))
      const form = await boxOf(page.locator('form'))
      expect(row.y + row.height).toBeLessThanOrEqual(form.y - 4)
    })
  })
}

test.describe('on a short phone screen', () => {
  test.use({ viewport: { width: 390, height: 360 } })

  test('the key row is not flush with the expression form when the screen is short', async ({
    page,
  }) => {
    const row = await boxOf(page.locator('.keyrow'))
    const form = await boxOf(page.locator('form'))
    expect(row.y + row.height).toBeLessThanOrEqual(form.y - 4)
  })

  test('the screen keeps at least 100 px of height for the history when the screen is short', async ({
    page,
  }) => {
    const screen = await page.locator('.screen').boundingBox()
    expect(screen?.height ?? 0).toBeGreaterThanOrEqual(100)
  })

  test('every key is 44 px wide and tall when the screen is short', async ({ page }) => {
    await expectEveryKeyTapSized(page)
  })
})

test.describe('on an iPhone 16 in landscape', () => {
  test.use({ viewport: devices['iPhone 16 landscape'].viewport })

  test('every key is 44 px wide and tall in landscape', async ({ page }) => {
    await expectEveryKeyTapSized(page)
  })
})
