import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import {
  mountApp,
  readText,
  textarea,
  typeKeys,
  typeText,
  unmountApp,
  type MountedApp,
} from './mountApp.ts'

describe('App argument hint', () => {
  let app: MountedApp
  const field = () => textarea(app.wrapper)
  const hint = () => app.wrapper.find('.arghint')
  const signature = () => readText(hint().element)
  const highlighted = () =>
    hint()
      .findAll('mark')
      .map((m) => readText(m.element))

  async function type(text: string) {
    await typeText(app.wrapper, text)
    await flushPromises()
  }

  async function moveCaret(position: number) {
    field().setSelectionRange(position, position)
    await app.wrapper.get('#expr').trigger('keyup')
    await flushPromises()
  }

  beforeEach(() => {
    app = mountApp()
    field().focus()
  })
  afterEach(() => {
    unmountApp(app)
  })

  it('shows the signature with the first argument highlighted after an opening bracket', async () => {
    await type('diff(')

    expect(signature()).toBe('diff(expr [, var])')
    expect(highlighted()).toEqual(['expr'])
    expect(document.activeElement).toBe(field())
  })

  it('the textarea is described by the hint while it shows', async () => {
    await type('diff(')

    expect(field().getAttribute('aria-describedby')).toBe('arghint')
    expect(app.wrapper.get('#arghint').classes()).toContain('arghint')
  })

  it('a comma moves the highlight to the variable as the text is typed', async () => {
    await type('diff(x, ')

    expect(highlighted()).toEqual(['var'])
  })

  it('moving the caret back into the first argument moves the highlight', async () => {
    await type('diff(x, y')
    expect(highlighted()).toEqual(['var'])

    await moveCaret(5)

    expect(highlighted()).toEqual(['expr'])
  })

  it('the hint goes when the caret leaves the brackets', async () => {
    await type('diff(x)')

    await moveCaret(7)

    expect(hint().exists()).toBe(false)
    expect(field().hasAttribute('aria-describedby')).toBe(false)
  })

  it('the hint hides when the input loses focus and returns when it is focused again', async () => {
    await type('diff(')

    await app.wrapper.get('#expr').trigger('blur')
    expect(hint().exists()).toBe(false)

    await app.wrapper.get('#expr').trigger('focus')
    expect(hint().exists()).toBe(true)
  })

  it('the hint hides while name suggestions show', async () => {
    await type('diff(sq')

    expect(app.wrapper.find('#suggestions').exists()).toBe(true)
    expect(hint().exists()).toBe(false)
  })

  it('the textarea is not described by the hint while name suggestions show', async () => {
    await type('diff(sq')

    expect(field().hasAttribute('aria-describedby')).toBe(false)
  })

  it('the hint is an overlay like the suggestions, so the dock does not move', async () => {
    await type('diff(')

    expect(hint().classes()).toContain('finder')
  })

  it('a backward selection follows its start, the side the arrow keys move', async () => {
    await type('diff(x, y)')

    field().setSelectionRange(5, 9, 'backward')
    await app.wrapper.get('#expr').trigger('keyup')
    await flushPromises()

    expect(highlighted()).toEqual(['expr'])
  })

  it('the hint hides while the history finder is open', async () => {
    await type('diff(')

    await app.wrapper.get('button[aria-label="Search history"]').trigger('click')
    await flushPromises()

    expect(hint().exists()).toBe(false)
  })

  it('the hint hides while a leader command is pending', async () => {
    await type('diff(')

    await typeKeys(field(), ',,')

    expect(field().value).toBe('diff(')
    expect(hint().exists()).toBe(false)
  })

  it('the hint is not shown on another tab', async () => {
    await type('diff(')

    await app.wrapper.get('[role=tab][aria-label=Graph]').trigger('click')
    await flushPromises()

    expect(hint().exists()).toBe(false)
  })
})
