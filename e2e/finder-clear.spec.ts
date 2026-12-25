import { expect, test, type Page } from '@playwright/test'
import { enter } from './helpers.ts'

// the leader is typed with real key events, so the finder opens the way a keyboard user opens it
async function openFinderByLeader(page: Page) {
  await page.getByLabel('Expression').pressSequentially(',,/')
  const search = page.getByRole('textbox', { name: 'Search history' })
  await expect(search).toBeFocused()
  return search
}

const selectedMatch = (page: Page) => page.locator('.matches li[aria-selected="true"] code')

test.describe('finder opened by the leader', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the leader is typed with a physical keyboard')
    await page.goto('/')
    await enter(page, ['2+3', '2+4', '2+5', '7*7'])
  })

  test('the leader and slash open the finder, which filters the history as it is typed', async ({
    page,
  }) => {
    const search = await openFinderByLeader(page)

    await search.pressSequentially('2+')

    await expect(page.locator('.matches li')).toHaveCount(3)
    await expect(selectedMatch(page)).toHaveText('2+5')
  })

  test('ArrowUp and Ctrl+R move the selection to older matches, and ArrowDown back', async ({
    page,
  }) => {
    const search = await openFinderByLeader(page)
    await search.pressSequentially('2+')

    await search.press('ArrowUp')
    await expect(selectedMatch(page)).toHaveText('2+4')
    await search.press('Control+r')
    await expect(selectedMatch(page)).toHaveText('2+3')
    await search.press('ArrowDown')
    await expect(selectedMatch(page)).toHaveText('2+4')
  })

  test('Enter picks the selected match into the expression and closes the finder', async ({
    page,
  }) => {
    const search = await openFinderByLeader(page)
    await search.pressSequentially('2+')
    await search.press('ArrowUp')

    await search.press('Enter')

    await expect(search).toBeHidden()
    await expect(page.getByLabel('Expression')).toHaveValue('2+4')
  })

  test('Escape closes the finder and leaves the expression as it was', async ({ page }) => {
    await page.getByLabel('Expression').fill('keep me')
    const search = await openFinderByLeader(page)
    await search.pressSequentially('2+')

    await search.press('Escape')

    await expect(search).toBeHidden()
    await expect(page.getByLabel('Expression')).toHaveValue('keep me')
  })

  test('Ctrl+R in the expression does not open the finder and is not consumed', async ({
    page,
  }) => {
    const field = page.getByLabel('Expression')
    await field.focus()
    // a bubble-phase window listener sees whether the field's handlers claimed the key
    await page.evaluate(() => {
      window.addEventListener('keydown', (event) => {
        document.body.dataset.ctrlRPrevented = String(event.defaultPrevented)
      })
    })

    await field.press('Control+r')

    await expect(page.locator('body')).toHaveAttribute('data-ctrl-r-prevented', 'false')
    await expect(page.getByRole('textbox', { name: 'Search history' })).toBeHidden()
  })
})

// the confirm blocks the click until it is answered, so the answer is set before the click
const CLEAR_PROMPT = 'Clear the history? Variables are kept.'

test('dismissing the clear-history prompt keeps the history', async ({ page }) => {
  await page.goto('/')
  await enter(page, ['2+3', '2+4', '2+5', '7*7'])
  const asked: string[] = []
  page.once('dialog', (dialog) => {
    asked.push(dialog.message())
    void dialog.dismiss()
  })

  await page.getByRole('button', { name: 'Clear history' }).click()

  await expect.poll(() => [...asked]).toEqual([CLEAR_PROMPT])
  await expect(page.locator('.screen .entry')).toHaveCount(4)
})

test('accepting the clear-history prompt empties the history and keeps the variables', async ({
  page,
}) => {
  await page.goto('/')
  await enter(page, ['2+3', '2+4', '2+5', '7*7', 'v = 4'])
  const asked: string[] = []
  page.once('dialog', (dialog) => {
    asked.push(dialog.message())
    void dialog.accept()
  })

  await page.getByRole('button', { name: 'Clear history' }).click()

  await expect.poll(() => [...asked]).toEqual([CLEAR_PROMPT])
  await expect(page.locator('.screen .entry')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Insert v,/ })).toBeVisible()
})
