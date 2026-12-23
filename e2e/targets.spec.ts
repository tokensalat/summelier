import { expect, test, type Locator, type Page } from '@playwright/test'

const TABS = ['Calc', 'Graph', 'CAS', 'Matrix', 'Vars', 'Docs', 'Settings'] as const
const MIN_TARGET_PX = 44
const CONTROLS =
  'button, a[href], [role=tab], [role=button], input:not([type=hidden]), select, textarea, summary'

// Visually-hidden controls (the clip pattern) are 1px or smaller; they are not tap targets.
const isVisuallyHidden = (box: { width: number; height: number }) =>
  box.width <= 1 || box.height <= 1

// Changelog PR links and the header version link are inline text links, not controls.
const isInlineTextLink = (element: Element) =>
  element.matches('.changelog a') || element.matches('header .version')

// A checkbox's 13px box is not the tap target; its enclosing label is.
const tapTargetOf = async (control: Locator): Promise<Locator> => {
  const isLabelledCheckbox = await control.evaluate(
    (element) => element.matches('input[type=checkbox]') && element.closest('label') !== null,
  )
  return isLabelledCheckbox ? control.locator('xpath=ancestor::label[1]') : control
}

const describe = (control: Locator) =>
  control.evaluate((element) => {
    const text = (element as HTMLElement).innerText?.trim()
    const value = (element as { value?: unknown }).value
    return (
      element.getAttribute('aria-label') ??
      element.getAttribute('title') ??
      (typeof value === 'string' && value !== '' ? value : undefined) ??
      (text || undefined) ??
      element.id ??
      element.tagName.toLowerCase()
    )
  })

async function undersizedControls(page: Page, tabName: string): Promise<string[]> {
  const controls = page.locator(CONTROLS)
  const offenders: string[] = []

  for (const index of Array.from({ length: await controls.count() }, (_, i) => i)) {
    const control = controls.nth(index)
    if (!(await control.isVisible()) || !(await control.isEnabled())) continue
    if (await control.evaluate(isInlineTextLink)) continue

    const target = await tapTargetOf(control)
    const box = await target.boundingBox()
    if (!box || isVisuallyHidden(box)) continue
    if (box.width >= MIN_TARGET_PX && box.height >= MIN_TARGET_PX) continue

    const name = await describe(control)
    offenders.push(`${tabName}: ${name} ${Math.round(box.width)}x${Math.round(box.height)}`)
  }

  return offenders
}

test('every touch control on every tab is at least 44x44 CSS px', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'touch targets only matter on touch screens')
  await page.goto('/')

  // A variable makes the Vars chips and the variable menu controls render.
  const field = page.getByLabel('Expression')
  await field.fill('x = 2+4')
  await field.press('Enter')

  const offenders: string[] = []
  for (const tabName of TABS) {
    await test.step(tabName, async () => {
      await page.getByRole('tab', { name: tabName, exact: true }).click()
      offenders.push(...(await undersizedControls(page, tabName)))
    })
  }

  expect(offenders).toEqual([])
})
