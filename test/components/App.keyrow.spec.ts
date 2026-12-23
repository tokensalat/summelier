import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mountApp, pressKey, textarea, typeText, unmountApp, type MountedApp } from './mountApp.ts'

describe('App key row and history taps', () => {
  let app: MountedApp
  const field = () => textarea(app.wrapper)
  const value = () => field().value
  const key = (title: string) => app.wrapper.get(`.keyrow button[title="${title}"]`)
  const tap = (label: string) => app.wrapper.get(`button[aria-label="${label}"]`)

  async function submit(text: string) {
    await typeText(app.wrapper, text)
    pressKey(field(), { key: 'Enter' })
    await flushPromises()
  }

  beforeEach(() => {
    app = mountApp()
  })
  afterEach(() => unmountApp(app))

  describe('key row', () => {
    it('a key is typed at the end of the input', async () => {
      await typeText(app.wrapper, 'x')

      await key('Power').trigger('click')
      await flushPromises()

      expect(value()).toBe('x^')
    })

    it('after a result, a key row operator on an empty input starts with ans', async () => {
      await submit('2+3')

      await key('Multiply').trigger('click')
      await flushPromises()

      expect(value()).toBe('ans*')
      expect(field().selectionStart).toBe(4)
    })

    it('a key row operator is not changed to ans when the input has text', async () => {
      await submit('2+3')
      await typeText(app.wrapper, '2')

      await key('Multiply').trigger('click')
      await flushPromises()

      expect(value()).toBe('2*')
    })

    it('a key goes in at the caret, not at the end', async () => {
      await typeText(app.wrapper, '2+3')
      field().setSelectionRange(1, 1)

      await key('Multiply').trigger('click')
      await flushPromises()

      expect(value()).toBe('2*+3')
    })

    it('a key replaces the selected text', async () => {
      await typeText(app.wrapper, '2+3')
      field().setSelectionRange(0, 1)

      await key('Multiply').trigger('click')
      await flushPromises()

      expect(value()).toBe('*+3')
    })

    it('square root goes in with its brackets and the caret inside them', async () => {
      await typeText(app.wrapper, 'x')

      await key('Square root').trigger('click')
      await flushPromises()

      expect(value()).toBe('x*sqrt()')
      expect(field().selectionStart).toBe(7)
    })

    it('a name key after a name gets a star so the two do not fuse', async () => {
      await typeText(app.wrapper, 'x')

      await key('Pi').trigger('click')
      await flushPromises()

      expect(value()).toBe('x*pi')
    })

    it('Minus inserts the ASCII hyphen the engine reads', async () => {
      await key('Minus').trigger('click')
      await flushPromises()

      expect(value()).toBe('-')
    })

    it('a key keeps focus in the input so the soft keyboard stays open', async () => {
      await key('Plus').trigger('click')
      await flushPromises()

      expect(document.activeElement).toBe(field())
    })
  })

  describe('tapping a past input or result', () => {
    it('tapping an input inserts it into the empty input', async () => {
      await submit('2+3')

      await tap('Insert 2+3').trigger('click')
      await flushPromises()

      expect(value()).toBe('2+3')
    })

    it('tapping a result inserts its value', async () => {
      await submit('2+3')

      await tap('Insert result 5').trigger('click')
      await flushPromises()

      expect(value()).toBe('5')
    })

    it('tapping a definition joins it to the input as a statement', async () => {
      await submit('x = 2+4')
      await typeText(app.wrapper, 'y = 1')

      await tap('Insert x = 2+4').trigger('click')
      await flushPromises()

      expect(value()).toBe('y = 1; x = 2+4')
    })

    it('tapping an error inserts the input that failed', async () => {
      await submit('2 +')

      await tap('Insert 2 +').trigger('click')
      await flushPromises()

      expect(value()).toBe('2 +')
    })

    it('a tap that drags across the entry inserts nothing', async () => {
      await submit('2+3')
      const button = tap('Insert 2+3').element
      button.dispatchEvent(new PointerEvent('pointerdown', { clientX: 10, clientY: 10 }))

      button.dispatchEvent(
        new MouseEvent('click', { bubbles: true, clientX: 60, clientY: 10, detail: 1 }),
      )
      await flushPromises()

      expect(value()).toBe('')
    })
  })
})
