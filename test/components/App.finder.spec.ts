import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import {
  mountApp,
  pressKey,
  readText,
  textarea,
  typeText,
  unmountApp,
  type MountedApp,
} from './mountApp.ts'

describe('App history finder', () => {
  let app: MountedApp
  const finder = () => app.wrapper.find('[role=search]')
  const searchField = () => app.wrapper.get<HTMLInputElement>('input[aria-label="Search history"]')
  const options = () => app.wrapper.findAll('[role=option] code').map((o) => readText(o.element))
  const selected = () =>
    app.wrapper.findAll('[role=option][aria-selected=true] code').map((o) => readText(o.element))
  const press = (init: KeyboardEventInit & { key: string }) => {
    const el = document.activeElement as HTMLElement
    return pressKey(el, init)
  }

  async function submit(text: string) {
    await typeText(app.wrapper, text)
    pressKey(textarea(app.wrapper), { key: 'Enter' })
    await flushPromises()
  }

  async function openFinder() {
    await app.wrapper.get('button[aria-label="Search history"]').trigger('click')
    await flushPromises()
  }

  beforeEach(async () => {
    app = mountApp()
    await submit('x = 2+4')
    await submit('y = 3*x')
    await submit('2+2')
  })
  afterEach(() => unmountApp(app))

  it('the search key opens the finder with its field focused', async () => {
    await openFinder()

    expect(finder().exists()).toBe(true)
    expect(document.activeElement).toBe(searchField().element)
  })

  it('typing narrows the list to the inputs that contain the query, newest at the bottom', async () => {
    await openFinder()

    await searchField().setValue('x')
    await flushPromises()

    expect(options()).toEqual(['x = 2+4', 'y = 3*x'])
    expect(selected()).toEqual(['y = 3*x'])
    expect(readText(app.wrapper.get('.prompt small').element)).toBe('1/2')
  })

  it('a query that matches nothing says so', async () => {
    await openFinder()

    await searchField().setValue('zzz')
    await flushPromises()

    expect(options()).toEqual([])
    expect(readText(app.wrapper.get('.finder .none').element)).toBe('no match')
    expect(readText(app.wrapper.get('.prompt small').element)).toBe('0/0')
  })

  it('Ctrl+R moves the selection to an older match', async () => {
    await openFinder()
    await searchField().setValue('x')

    press({ key: 'r', ctrlKey: true })
    await flushPromises()

    expect(selected()).toEqual(['x = 2+4'])
    expect(readText(app.wrapper.get('.prompt small').element)).toBe('2/2')
  })

  it('Ctrl+R stops at the oldest match', async () => {
    await openFinder()
    await searchField().setValue('x')
    press({ key: 'r', ctrlKey: true })
    press({ key: 'r', ctrlKey: true })
    await flushPromises()

    expect(selected()).toEqual(['x = 2+4'])
  })

  it('Down moves the selection back to a newer match', async () => {
    await openFinder()
    await searchField().setValue('x')
    press({ key: 'ArrowUp' })

    press({ key: 'ArrowDown' })
    await flushPromises()

    expect(selected()).toEqual(['y = 3*x'])
  })

  it('Enter puts the selected match in the input, closes the finder and focuses the input', async () => {
    await openFinder()
    await searchField().setValue('x')
    press({ key: 'r', ctrlKey: true })

    press({ key: 'Enter' })
    await flushPromises()

    expect(finder().exists()).toBe(false)
    expect(textarea(app.wrapper).value).toBe('x = 2+4')
    expect(document.activeElement).toBe(textarea(app.wrapper))
  })

  it('a press on a match puts it in the input and closes the finder', async () => {
    await openFinder()
    await searchField().setValue('x')
    const match = app.wrapper
      .findAll('[role=option]')
      .find((option) => readText(option.find('code').element) === 'x = 2+4')!

    await match.trigger('mousedown')
    await flushPromises()

    expect(finder().exists()).toBe(false)
    expect(textarea(app.wrapper).value).toBe('x = 2+4')
  })

  it('Escape closes the finder and leaves the input as it was', async () => {
    await typeText(app.wrapper, 'draft')
    await openFinder()
    await searchField().setValue('x')

    press({ key: 'Escape' })
    await flushPromises()

    expect(finder().exists()).toBe(false)
    expect(textarea(app.wrapper).value).toBe('draft')
  })

  it('leaving the finder field closes it', async () => {
    await openFinder()

    await searchField().trigger('blur')
    await flushPromises()

    expect(finder().exists()).toBe(false)
  })

  it('a key on the keyrow edits the query while the finder is open', async () => {
    await openFinder()
    await searchField().setValue('')

    await app.wrapper.get('button[title="Power"]').trigger('click')
    await flushPromises()

    expect(searchField().element.value).toBe('^')
    expect(finder().exists()).toBe(true)
    expect(textarea(app.wrapper).value).toBe('')
  })
})
