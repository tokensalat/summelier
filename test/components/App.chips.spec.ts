import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { useCalcStore } from '../../src/stores/calc.ts'
import {
  mountApp,
  pressKey,
  readText,
  textarea,
  typeText,
  unmountApp,
  type MountedApp,
} from './mountApp.ts'

describe('App variable chips', () => {
  let app: MountedApp
  const field = () => textarea(app.wrapper)
  const value = () => field().value
  const chip = (name: string) => app.wrapper.get(`.varbar button[aria-label^="Insert ${name},"]`)
  const chipElement = (name: string) => chip(name).element as HTMLElement
  const menu = () => app.wrapper.find('.pastemenu')
  const vars = () => Object.keys(useCalcStore(app.pinia).vars)

  async function submit(text: string) {
    await typeText(app.wrapper, text)
    pressKey(field(), { key: 'Enter' })
    await flushPromises()
  }

  beforeEach(async () => {
    app = mountApp()
    await submit('x = 2+4')
    await submit('y = 3')
  })
  afterEach(() => {
    vi.useRealTimers()
    unmountApp(app)
  })

  it('each variable shows its handle and inserts its name when clicked', async () => {
    expect(readText(app.wrapper.get('.varbar .handle').element)).toBe('1')

    await chip('y').trigger('click')
    await flushPromises()

    expect(value()).toBe('y')
    expect(document.activeElement).toBe(field())
  })

  it('a click inserts the form chosen in Settings', async () => {
    await app.wrapper.get('[role=tab][aria-label=Settings]').trigger('click')
    await app.wrapper.get('select').setValue('body')
    await app.wrapper.get('[role=tab][aria-label=Calc]').trigger('click')

    await chip('x').trigger('click')
    await flushPromises()

    expect(value()).toBe('2 + 4')
  })

  it('Ctrl+click replaces the whole input with the variable', async () => {
    await typeText(app.wrapper, 'abc')

    await chip('y').trigger('click', { ctrlKey: true })
    await flushPromises()

    expect(value()).toBe('y')
  })

  it('Shift+click opens the paste menu with the three forms and their text', async () => {
    await chip('x').trigger('click', { shiftKey: true })
    await flushPromises()

    expect(menu().exists()).toBe(true)
    const forms = menu()
      .findAll('button')
      .map((b) => readText(b.element))
    expect(forms).toEqual(['Name x', 'Body 2 + 4', 'Definition x = 2 + 4'])
  })

  it('a form in the menu pastes that form and closes the menu', async () => {
    await chip('x').trigger('click', { altKey: true })
    await menu().findAll('button')[1].trigger('click')
    await flushPromises()

    expect(value()).toBe('2 + 4')
    expect(menu().exists()).toBe(false)
  })

  it('right-click opens the menu too', async () => {
    await chip('y').trigger('contextmenu')
    await flushPromises()

    expect(menu().exists()).toBe(true)
  })

  it('Escape closes the menu and returns focus to the chip that opened it', async () => {
    await chip('y').trigger('contextmenu')
    await flushPromises()

    pressKey(window as unknown as EventTarget, { key: 'Escape' })
    await flushPromises()

    expect(menu().exists()).toBe(false)
    expect(document.activeElement).toBe(chip('y').element)
  })

  it('a press inside the menu keeps it open until a form is picked', async () => {
    await chip('y').trigger('contextmenu')
    await flushPromises()

    menu()
      .find('button')
      .element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await flushPromises()

    expect(menu().exists()).toBe(true)
  })

  it('a press outside the menu closes it', async () => {
    await chip('y').trigger('contextmenu')
    await flushPromises()

    window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await flushPromises()

    expect(menu().exists()).toBe(false)
  })

  describe('long press on touch', () => {
    const touch = (type: string, x = 5) =>
      chipElement('x').dispatchEvent(
        new PointerEvent(type, { pointerType: 'touch', clientX: x, clientY: 5, bubbles: true }),
      )

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })

    it('holding a chip for 450 ms opens the menu, and the release does not insert', async () => {
      touch('pointerdown')
      await vi.advanceTimersByTimeAsync(450)
      await flushPromises()
      expect(menu().exists()).toBe(true)

      touch('pointerup')
      chipElement('x').click()
      await flushPromises()

      expect(value()).toBe('')
    })

    it('no menu opens at 449 ms, and one opens at 450 ms', async () => {
      touch('pointerdown')
      await vi.advanceTimersByTimeAsync(449)
      await flushPromises()
      expect(menu().exists()).toBe(false)

      await vi.advanceTimersByTimeAsync(1)
      await flushPromises()
      expect(menu().exists()).toBe(true)
    })

    it('a quick tap before 450 ms inserts the name and opens no menu', async () => {
      touch('pointerdown')
      touch('pointerup')
      chipElement('x').click()
      await vi.advanceTimersByTimeAsync(450)
      await flushPromises()

      expect(value()).toBe('x')
      expect(menu().exists()).toBe(false)
    })

    it('a finger that slides away before 450 ms cancels the long press', async () => {
      touch('pointerdown')
      touch('pointermove', 40)
      await vi.advanceTimersByTimeAsync(450)
      await flushPromises()

      expect(menu().exists()).toBe(false)
    })
  })

  it('the delete button removes its variable', async () => {
    await app.wrapper.get('button[aria-label="Delete y"]').trigger('click')
    await flushPromises()

    expect(vars()).toEqual(['x'])
  })

  it('Clear all removes every variable after confirmation', async () => {
    const ask = vi.fn(() => true)
    vi.stubGlobal('confirm', ask)

    await app.wrapper.get('button.clearvars').trigger('click')
    await flushPromises()
    vi.unstubAllGlobals()

    expect(ask).toHaveBeenCalledWith('Delete all variables and functions? The history is kept.')
    expect(vars()).toEqual([])
    expect(readText(app.wrapper.get('.varbar .empty').element)).toBe(
      'No variables yet, try x = 2+4',
    )
  })

  it('declining Clear all keeps the variables', async () => {
    vi.stubGlobal('confirm', () => false)

    await app.wrapper.get('button.clearvars').trigger('click')
    await flushPromises()
    vi.unstubAllGlobals()

    expect(vars()).toEqual(['x', 'y'])
  })
})
