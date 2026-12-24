import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { useCalcStore } from '../../src/stores/calc.ts'
import { parseChangelog } from '../../src/changelog.ts'
import changelogRaw from '../../CHANGELOG.md?raw'
import {
  mountApp,
  pressKey,
  readText,
  textarea,
  typeChar,
  typeText,
  unmountApp,
  type MountedApp,
} from './mountApp.ts'

describe('App input', () => {
  let app: MountedApp
  const press = (init: KeyboardEventInit & { key: string }) => pressKey(textarea(app.wrapper), init)
  const value = () => textarea(app.wrapper).value
  const history = () => useCalcStore(app.pinia).history.map((entry) => entry.input)
  async function submit(text: string) {
    await typeText(app.wrapper, text)
    press({ key: 'Enter' })
    await flushPromises()
  }

  beforeEach(() => {
    app = mountApp()
  })
  afterEach(() => unmountApp(app))

  describe('Enter and Shift+Enter', () => {
    it('Enter runs the input, records it and clears the field', async () => {
      await typeText(app.wrapper, 'x = 2+4')

      press({ key: 'Enter' })
      await flushPromises()

      expect(history()).toEqual(['x = 2+4'])
      expect(value()).toBe('')
    })

    it('Enter on a blank input runs nothing and keeps the blanks', async () => {
      await typeText(app.wrapper, '   ')

      press({ key: 'Enter' })
      await flushPromises()

      expect(history()).toEqual([])
      expect(value()).toBe('   ')
    })

    it('Shift+Enter is left to the browser, so no line is run', async () => {
      await typeText(app.wrapper, '2+3')

      const event = press({ key: 'Enter', shiftKey: true })
      await flushPromises()

      expect(event.defaultPrevented).toBe(false)
      expect(history()).toEqual([])
      expect(value()).toBe('2+3')
    })
  })

  it('the Enter button in the form runs the input like the Enter key', async () => {
    await typeText(app.wrapper, '2+3')

    await app.wrapper.get('button[aria-label="Enter"]').trigger('click')
    await flushPromises()

    expect(history()).toEqual(['2+3'])
    expect(value()).toBe('')
  })

  describe('an operator on an empty input continues the last result', () => {
    it('after a result, a typed + starts the input with ans', async () => {
      await submit('2+3')

      await typeChar(textarea(app.wrapper), '+')
      await flushPromises()

      expect(value()).toBe('ans+')
      expect(textarea(app.wrapper).selectionStart).toBe(4)
    })

    it('a typed minus is not an operator that continues a result', async () => {
      await submit('2+3')

      await typeChar(textarea(app.wrapper), '-')
      await flushPromises()

      expect(value()).toBe('-')
    })

    it('before any result, a typed + is typed as it is', async () => {
      await typeChar(textarea(app.wrapper), '+')
      await flushPromises()

      expect(value()).toBe('+')
    })

    it('an operator typed after other text is not changed to ans', async () => {
      await submit('2+3')
      await typeText(app.wrapper, '2')

      await typeChar(textarea(app.wrapper), '+')
      await flushPromises()

      expect(value()).toBe('2+')
    })
  })

  describe('Up and Down browse the inputs', () => {
    beforeEach(async () => {
      await submit('a = 1')
      await submit('b = 2')
    })

    it('Up from the first line recalls the newest input, then older ones', async () => {
      await typeText(app.wrapper, '2+')

      press({ key: 'ArrowUp' })
      await flushPromises()
      expect(value()).toBe('b = 2')

      press({ key: 'ArrowUp' })
      await flushPromises()
      expect(value()).toBe('a = 1')
    })

    it('Up stops at the oldest input', async () => {
      await typeText(app.wrapper, '2+')
      press({ key: 'ArrowUp' })
      press({ key: 'ArrowUp' })
      press({ key: 'ArrowUp' })
      await flushPromises()

      expect(value()).toBe('a = 1')
    })

    it('Down walks back to newer inputs and then to the line being typed', async () => {
      await typeText(app.wrapper, '2+')
      press({ key: 'ArrowUp' })
      press({ key: 'ArrowUp' })
      await flushPromises()

      press({ key: 'ArrowDown' })
      await flushPromises()
      expect(value()).toBe('b = 2')

      press({ key: 'ArrowDown' })
      await flushPromises()
      expect(value()).toBe('2+')
    })

    it('Up inside a multi-line input moves the caret, it does not recall', async () => {
      await typeText(app.wrapper, 'one\ntwo')

      press({ key: 'ArrowUp' })
      await flushPromises()

      expect(value()).toBe('one\ntwo')
    })

    it('Up with Shift held is not a recall key', async () => {
      await typeText(app.wrapper, '2+')

      press({ key: 'ArrowUp', shiftKey: true })
      await flushPromises()

      expect(value()).toBe('2+')
    })
  })

  describe('results and errors', () => {
    it('a numeric result is shown under its input', async () => {
      await submit('1/4')

      expect(readText(app.wrapper.get('.entry .num').element)).toBe('≈ 0.25')
    })

    it('a numeric value that only repeats the exact result has no ≈ button', async () => {
      await submit('a = 1')

      expect(app.wrapper.find('.entry .num').exists()).toBe(false)
      expect(app.wrapper.get('.entry .recall-result').attributes('aria-label')).toBe(
        'Insert result 1',
      )
    })

    it('with the ≈ button hidden, tapping the exact result still inserts it', async () => {
      await submit('2+3')
      expect(app.wrapper.find('.entry .num').exists()).toBe(false)

      await app.wrapper.get('.entry .recall-result').trigger('click')
      await flushPromises()

      expect(value()).toBe('5')
    })

    it('with the ≈ button hidden, tapping the result inserts the value, not the typed expression', async () => {
      await submit('5 km / 3 hour')
      const { numeric } = useCalcStore(app.pinia).history[0]
      expect(app.wrapper.find('.entry .num').exists()).toBe(false)

      await app.wrapper.get('.entry .recall-result').trigger('click')
      await flushPromises()

      expect(value()).toContain(numeric)
      expect(value()).not.toContain('5 km')
    })

    it('a result with no ans still inserts its value when its ≈ button is hidden', async () => {
      useCalcStore(app.pinia).history.push({
        input: 'x',
        inputTex: 'x',
        numeric: '5',
        symbolic: '5',
        symbolicTex: '5',
      })
      await flushPromises()

      await app.wrapper.get('.entry .recall-result').trigger('click')
      await flushPromises()

      expect(value()).toBe('5')
    })

    it('an error is shown with the message the calculator gave', async () => {
      await submit('2 +')

      const message = useCalcStore(app.pinia).history[0].error
      expect(message).toBeTruthy()
      expect(readText(app.wrapper.get('.entry .error .bubble').element)).toContain(message)
    })
  })

  describe('tabs', () => {
    it('the selected tab is marked and shows its own content', async () => {
      await submit('x = 2+4')
      await app.wrapper.get('[role=tab][aria-label=Vars]').trigger('click')

      expect(app.wrapper.get('[role=tab][aria-label=Vars]').attributes('aria-selected')).toBe(
        'true',
      )
      expect(app.wrapper.get('[role=tab][aria-label=Calc]').attributes('aria-selected')).toBe(
        'false',
      )
      const annotations = app.wrapper.findAll('.screen annotation').map((a) => a.text())
      expect(annotations).toContain('x = 2+4')
    })

    it('Vars says so when there are no variables', async () => {
      await app.wrapper.get('[role=tab][aria-label=Vars]').trigger('click')

      expect(readText(app.wrapper.get('.screen').element)).toContain(
        'No variables yet. Try x = 2+4',
      )
    })

    it('Docs shows the help and every changelog entry, newest first', async () => {
      await app.wrapper.get('[role=tab][aria-label=Docs]').trigger('click')

      const entries = parseChangelog(changelogRaw)
      const shownTitles = app.wrapper.findAll('.changelog h4').map((h) => readText(h.element))
      expect(shownTitles).toHaveLength(entries.length)
      expect(shownTitles[0]).toContain(entries[0].title)
      expect(readText(app.wrapper.get('.screen pre').element)).toContain('Try:')
    })

    it('a tab with no content yet says it is coming soon', async () => {
      await app.wrapper.get('[role=tab][aria-label=Matrix]').trigger('click')

      expect(readText(app.wrapper.get('.screen .soon').element)).toBe('Matrix is coming soon.')
    })
  })
})
