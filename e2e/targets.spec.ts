import { expect, test, type Locator, type Page } from '@playwright/test'

const TABS = ['Calc', 'Graph', 'Matrix', 'Vars', 'Docs', 'Settings'] as const
const MIN_TARGET_PX = 44
const CONTROLS =
  'button, a[href], [role=tab], [role=button], [role=option], input:not([type=hidden]), select, textarea, summary'

// Visually-hidden controls (the clip pattern) are 1px or smaller; they are not tap targets.
const isVisuallyHidden = (box: { width: number; height: number }) =>
  box.width <= 1 || box.height <= 1

// Changelog PR links are inline text links, not controls (WCAG 2.5.8 inline exception).
const isInlineTextLink = (element: Element) => element.matches('.changelog a')

// A checkbox's 13px box is not the tap target; its enclosing label is.
const tapTargetOf = async (control: Locator): Promise<Locator> => {
  const isLabelledCheckbox = await control.evaluate(
    (element) => element.matches('input[type=checkbox]') && element.closest('label') !== null,
  )
  return isLabelledCheckbox ? control.locator('xpath=ancestor::label[1]') : control
}

const nameOf = (control: Locator) =>
  control.evaluate((element) => {
    const text = (element as HTMLElement).innerText?.trim()
    const value = (element as { value?: unknown }).value
    return (
      element.getAttribute('aria-label') ??
      element.getAttribute('title') ??
      (typeof value === 'string' && value !== '' ? value : undefined) ??
      (text || undefined) ??
      (element.id || element.tagName.toLowerCase())
    )
  })

async function undersizedControls(
  page: Page,
  label: string,
  selector = CONTROLS,
): Promise<string[]> {
  const controls = page.locator(selector)
  const offenders: string[] = []

  for (const index of Array.from({ length: await controls.count() }, (_, i) => i)) {
    const control = controls.nth(index)
    if (!(await control.isVisible())) continue
    if (await control.evaluate(isInlineTextLink)) continue

    const target = await tapTargetOf(control)
    const box = await target.boundingBox()
    if (!box || isVisuallyHidden(box)) continue
    if (box.width >= MIN_TARGET_PX && box.height >= MIN_TARGET_PX) continue

    const name = await nameOf(control)
    offenders.push(`${label}: ${name} ${Math.round(box.width)}x${Math.round(box.height)}`)
  }

  return offenders
}

test('every touch control on every tab is at least 44x44 CSS px', async ({ page }) => {
  await page.goto('/')
  test.skip(
    !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)),
    'tap targets only grow on coarse pointers',
  )

  // A variable makes the Vars chips and the variable menu controls render.
  const field = page.getByLabel('Expression')
  await field.fill('x = 2+4')
  await field.press('Enter')
  // a command result has a Plot button, which must be a full-size target too
  await field.fill('diff(x^2)')
  await field.press('Enter')

  // Graph is always mounted, so its curve chips, sliders and remove buttons must exist before the audit.
  await page.getByRole('tab', { name: 'Graph', exact: true }).click()
  for (const expression of ['f(x) = x^2', 'a*x^2']) {
    await field.fill(expression)
    await field.press('Enter')
  }

  const offenders: string[] = []
  for (const tabName of TABS) {
    await test.step(tabName, async () => {
      await page.getByRole('tab', { name: tabName, exact: true }).click()
      offenders.push(...(await undersizedControls(page, tabName)))
    })
  }

  await test.step('Calc paste menu and history finder', async () => {
    await page.getByRole('tab', { name: 'Calc', exact: true }).click()
    await page.locator('.vars .chip:not(.del)').first().dispatchEvent('contextmenu')
    await expect(page.locator('.pastemenu')).toBeVisible()
    offenders.push(...(await undersizedControls(page, 'Paste menu', '.pastemenu button')))
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: 'Search history' }).tap()
    await expect(page.locator('.finder')).toBeVisible()
    offenders.push(
      ...(await undersizedControls(page, 'History finder', '.finder input, .finder .matches li')),
    )
    await page.keyboard.press('Escape')
  })

  expect(offenders).toEqual([])
})

test('the Plot button of a command result keeps the size of a chip with a fine pointer', async ({
  page,
}) => {
  await page.goto('/')
  test.skip(
    !(await page.evaluate(() => matchMedia('(pointer: fine)').matches)),
    'the size of a chip is only checked for a fine pointer',
  )

  const field = page.getByLabel('Expression')
  await field.fill('diff(x^2)')
  await field.press('Enter')

  const plot = page.getByRole('button', { name: 'Plot x ^ 2 and 2 * x' })
  const box = await plot.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.height).toBeLessThanOrEqual(40)
  expect(box!.width).toBeLessThanOrEqual(160)
})
