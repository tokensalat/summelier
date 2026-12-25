import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

interface SafeAreaInsets {
  top: number
  left: number
  right: number
  bottom: number
}

const LANDSCAPE_PHONES = [
  { width: 844, height: 390 },
  { width: 667, height: 375 },
]
const NOTCH_AND_HOME_INDICATOR: SafeAreaInsets = { top: 0, left: 47, right: 47, bottom: 21 }

test('the page asks for the whole screen so notches and the home indicator can be padded', async ({
  page,
}) => {
  await page.goto('/')
  const content = await page.locator('meta[name=viewport]').getAttribute('content')
  expect(content).toContain('viewport-fit=cover')
})

test('the browser chrome is tinted with the app background', async ({ page }) => {
  await page.goto('/')
  const themeColour = page.locator('meta[name=theme-color]')
  await expect(themeColour).toHaveCount(1)
  await expect(themeColour).toHaveAttribute('content', '#f7f5fb')
})

test('the installed app opens standalone in the app background colour', async ({ page }) => {
  await page.goto('/')
  const href = await page.locator('link[rel=manifest]').getAttribute('href')
  expect(href).not.toBeNull()
  const response = await page.request.get(new URL(href ?? '', page.url()).toString())
  expect(response.ok()).toBe(true)
  const manifest = await response.json()
  expect(manifest.display).toBe('standalone')
  expect(manifest.theme_color).toBe('#f7f5fb')
  expect(manifest.background_color).toBe('#f7f5fb')
  expect(manifest.name).toBe('Summelier')
  expect(manifest.icons.some((icon: { sizes: string }) => icon.sizes === '512x512')).toBe(true)
  for (const icon of manifest.icons as { src: string }[]) {
    const iconResponse = await page.request.get(
      new URL(icon.src, new URL(href ?? '', page.url())).toString(),
    )
    expect(iconResponse.ok(), icon.src).toBe(true)
    // a missing file falls back to index.html, which is not an image
    expect(iconResponse.headers()['content-type'], icon.src).toMatch(/^image\//)
  }
})

// Chromium only: the CDP override that fakes notches is not available in other engines
async function isCoarsePointer(page: Page): Promise<boolean> {
  return page.evaluate(() => matchMedia('(pointer: coarse)').matches)
}

async function applySafeAreaInsets(page: Page, insets: SafeAreaInsets): Promise<void> {
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
}

async function paddingOf(page: Page, selector: string) {
  return page.locator(selector).evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      top: style.paddingTop,
      right: style.paddingRight,
      bottom: style.paddingBottom,
      left: style.paddingLeft,
    }
  })
}

test('a tall phone keeps the calculator at its normal 0.75rem padding under the insets', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Chromium only: fakes the safe-area insets over CDP')
  await page.setViewportSize({ width: 390, height: 800 })
  test.skip(!(await isCoarsePointer(page)), 'coarse pointers only')
  await applySafeAreaInsets(page, NOTCH_AND_HOME_INDICATOR)
  await page.goto('/')

  expect((await paddingOf(page, '.calc')).left).toBe('12px')
})

test.describe('landscape phone', () => {
  for (const viewport of LANDSCAPE_PHONES) {
    const label = `${viewport.width}x${viewport.height}`

    test(`at ${label} without safe-area insets the app adds no padding`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'Chromium only: fakes the safe-area insets over CDP')
      await page.setViewportSize(viewport)
      test.skip(!(await isCoarsePointer(page)), 'coarse pointers only')
      await page.goto('/')

      expect(await paddingOf(page, '#app')).toEqual({
        top: '0px',
        right: '0px',
        bottom: '0px',
        left: '0px',
      })
    })

    test(`at ${label} the app pads itself by the safe-area insets`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'Chromium only: fakes the safe-area insets over CDP')
      await page.setViewportSize(viewport)
      test.skip(!(await isCoarsePointer(page)), 'coarse pointers only')
      await applySafeAreaInsets(page, NOTCH_AND_HOME_INDICATOR)
      await page.goto('/')

      expect(await paddingOf(page, '#app')).toEqual({
        top: '0px',
        right: '47px',
        bottom: '21px',
        left: '47px',
      })
    })

    test(`at ${label} the calculator does not add the insets a second time`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'Chromium only: fakes the safe-area insets over CDP')
      await page.setViewportSize(viewport)
      test.skip(!(await isCoarsePointer(page)), 'coarse pointers only')
      await applySafeAreaInsets(page, NOTCH_AND_HOME_INDICATOR)
      await page.goto('/')

      // Short viewports use the tighter 0.5rem side padding
      const isShort = await page.evaluate(() => document.documentElement.hasAttribute('data-short'))
      expect((await paddingOf(page, '.calc')).left).toBe(isShort ? '8px' : '12px')
    })

    test(`at ${label} the page does not scroll sideways and the history stays usable with insets applied`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'Chromium only: fakes the safe-area insets over CDP')
      await page.setViewportSize(viewport)
      test.skip(!(await isCoarsePointer(page)), 'coarse pointers only')
      await applySafeAreaInsets(page, NOTCH_AND_HOME_INDICATOR)
      await page.goto('/')

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }))
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth)

      const screenBox = await page.locator('.screen').boundingBox()
      expect(screenBox?.height ?? 0).toBeGreaterThanOrEqual(80)
    })
  }
})
