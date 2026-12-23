import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { useCalcStore } from '../../src/stores/calc.ts'
import {
  mountApp,
  pressKey,
  readText,
  textarea,
  typeKeys,
  typeText,
  unmountApp,
  type MountedApp,
} from './mountApp.ts'

describe('App leader commands', () => {
  let app: MountedApp
  const value = () => textarea(app.wrapper).value
  const vars = () => Object.keys(useCalcStore(app.pinia).vars)
  const hint = () => readText(app.wrapper.get('.dock').element)
  const press = (init: KeyboardEventInit & { key: string }) => pressKey(textarea(app.wrapper), init)
  // happy-dom has no confirm dialog: the test answers it
  const answer = (reply: boolean) => {
    const ask = vi.fn(() => reply)
    vi.stubGlobal('confirm', ask)
    return ask
  }

  async function submit(text: string) {
    await typeText(app.wrapper, text)
    press({ key: 'Enter' })
    await flushPromises()
  }

  beforeEach(async () => {
    app = mountApp()
    await submit('x = 2+4')
    await submit('y = 3')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    unmountApp(app)
  })

  it('the leader is removed from the input and a command is awaited', async () => {
    await typeKeys(textarea(app.wrapper), ',,')

    expect(value()).toBe('')
    expect(hint()).toContain('then')
  })

  it('a single comma is typed as it is', async () => {
    await typeKeys(textarea(app.wrapper), ',')

    expect(value()).toBe(',')
  })

  it('Escape cancels a pending command, and the next key is typed normally', async () => {
    await typeKeys(textarea(app.wrapper), ',,p')

    press({ key: 'Escape' })
    await typeKeys(textarea(app.wrapper), '2')

    expect(value()).toBe('2')
  })

  describe('paste', () => {
    it(', , p 2 then Enter pastes the second variable in the default form, its name', async () => {
      await typeKeys(textarea(app.wrapper), ',,p2')

      press({ key: 'Enter' })
      await flushPromises()

      expect(value()).toBe('y')
    })

    it(', , p 2 b pastes the body of the second variable', async () => {
      await typeKeys(textarea(app.wrapper), ',,p2b')
      await flushPromises()

      expect(value()).toBe('3')
    })

    it(', , p 1 d pastes the full definition of the first variable', async () => {
      await typeKeys(textarea(app.wrapper), ',,p1d')
      await flushPromises()

      expect(value()).toBe('x = 2 + 4')
    })

    it('a handle that names no variable pastes nothing', async () => {
      await typeKeys(textarea(app.wrapper), ',,p9')

      press({ key: 'Enter' })
      await flushPromises()

      expect(value()).toBe('')
    })

    it('a key that is no handle cancels the paste', async () => {
      await typeKeys(textarea(app.wrapper), ',,p!')
      await flushPromises()

      expect(hint()).not.toContain('paste')
    })
  })

  describe('search', () => {
    it(', , / opens the history finder with its field focused', async () => {
      await typeKeys(textarea(app.wrapper), ',,/')

      expect(app.wrapper.find('[role=search]').exists()).toBe(true)
      expect(document.activeElement).toBe(
        app.wrapper.get('input[aria-label="Search history"]').element,
      )
    })
  })

  describe('clear history', () => {
    it(', , c clears the history after confirmation and keeps the variables', async () => {
      const ask = answer(true)

      await typeKeys(textarea(app.wrapper), ',,c')

      expect(ask).toHaveBeenCalledWith('Clear the history? Variables are kept.')
      expect(useCalcStore(app.pinia).history).toEqual([])
      expect(vars()).toEqual(['x', 'y'])
    })

    it('declining the confirmation keeps the history', async () => {
      answer(false)

      await typeKeys(textarea(app.wrapper), ',,c')

      expect(useCalcStore(app.pinia).history).toHaveLength(2)
    })
  })

  describe('delete variable', () => {
    it(', , d 1 deletes the first variable after confirmation', async () => {
      const ask = answer(true)

      await typeKeys(textarea(app.wrapper), ',,d1')
      await flushPromises()

      expect(ask).toHaveBeenCalledWith('Delete x?')
      expect(vars()).toEqual(['y'])
      expect(app.wrapper.findAll('.varbar .chip[aria-label^="Insert"]')).toHaveLength(1)
    })

    it('declining the confirmation keeps the variable', async () => {
      answer(false)

      await typeKeys(textarea(app.wrapper), ',,d1')
      await flushPromises()

      expect(vars()).toEqual(['x', 'y'])
    })

    it('a handle that names no variable asks about nothing', async () => {
      const ask = answer(true)

      await typeKeys(textarea(app.wrapper), ',,d9')
      await flushPromises()

      expect(ask).not.toHaveBeenCalled()
      expect(vars()).toEqual(['x', 'y'])
    })
  })

  describe('clear button', () => {
    it('clears the history after confirmation', async () => {
      answer(true)

      await app.wrapper.get('button.clear').trigger('click')
      await flushPromises()

      expect(useCalcStore(app.pinia).history).toEqual([])
    })

    it('is disabled while there is no history', async () => {
      answer(true)
      await app.wrapper.get('button.clear').trigger('click')
      await flushPromises()

      expect(app.wrapper.get('button.clear').attributes('disabled')).toBeDefined()
    })
  })
})
