import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { useCalcStore } from '../../src/stores/calc.ts'
import { mountApp, pressKey, textarea, typeText, unmountApp, type MountedApp } from './mountApp.ts'

/**
 * An IME composes: the element shows the text, but no input event has reached the model yet.
 * The compositionstart mark keeps Vue from writing the model back over the element.
 */
function composeText(el: HTMLTextAreaElement, text: string): void {
  el.dispatchEvent(new Event('compositionstart', { bubbles: true }))
  el.value = text
  el.setSelectionRange(text.length, text.length)
}

/** The model is script state, which the public wrapper type does not declare. */
const modelText = (wrapper: VueWrapper): string =>
  (wrapper.vm as unknown as { input: string }).input

describe('App input during IME composition', () => {
  let app: MountedApp
  const field = () => textarea(app.wrapper)
  const key = (title: string) => app.wrapper.get(`.keyrow button[title="${title}"]`)
  const tap = (label: string) => app.wrapper.get(`button[aria-label="${label}"]`)

  async function submit(text: string) {
    await typeText(app.wrapper, text)
    pressKey(field(), { key: 'Enter' })
    await flushPromises()
  }

  /** Element and model agree on `text`: the composed text is what the next render shows. */
  function expectConsistent(text: string) {
    expect(field().value).toBe(text)
    expect(modelText(app.wrapper)).toBe(text)
  }

  beforeEach(async () => {
    app = mountApp()
    await submit('x = 2+4')
    await submit('2+3')
  })
  afterEach(() => unmountApp(app))

  it('a key row key is typed at the caret of the composed text', async () => {
    composeText(field(), '2+3')

    await key('Power').trigger('click')
    await flushPromises()

    expectConsistent('2+3^')
  })

  it('a variable chip is inserted after the composed text', async () => {
    composeText(field(), 'a+')

    await app.wrapper.get('.varbar button[aria-label^="Insert x,"]').trigger('click')
    await flushPromises()

    expectConsistent('a+x')
  })

  it('a history tap is inserted into the composed text', async () => {
    composeText(field(), 'x*')

    await tap('Insert 2+3').trigger('click')
    await flushPromises()

    expectConsistent('x*(2+3)')
  })

  it('Enter submits the composed text and clears both element and model', async () => {
    composeText(field(), '2+3')

    pressKey(field(), { key: 'Enter' })
    await flushPromises()

    expect(useCalcStore(app.pinia).history.map((entry) => entry.input)).toContain('2+3')
    expectConsistent('')
  })

  it('Up recalls an older input and Down returns the composed text as typed', async () => {
    composeText(field(), '2+')

    pressKey(field(), { key: 'ArrowUp' })
    await flushPromises()
    expectConsistent('2+3')

    pressKey(field(), { key: 'ArrowDown' })
    await flushPromises()
    expectConsistent('2+')
  })

  it('accepting a finder match replaces the composed text with the match', async () => {
    composeText(field(), 'zz')
    await app.wrapper.get('button[aria-label="Search history"]').trigger('click')
    await flushPromises()
    const search = app.wrapper.get<HTMLInputElement>('input[aria-label="Search history"]')
    await search.setValue('x =')
    await flushPromises()

    pressKey(search.element, { key: 'Enter' })
    await flushPromises()

    expectConsistent('x = 2+4')
  })
})
