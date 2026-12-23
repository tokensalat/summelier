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

describe('App name suggestions', () => {
  let app: MountedApp
  const field = () => textarea(app.wrapper)
  const value = () => field().value
  const list = () => app.wrapper.find('[aria-label="Name suggestions"]')
  const options = () => app.wrapper.findAll('[aria-label="Name suggestions"] [role=option]')
  // a function is labelled with its brackets, e.g. sin()
  const names = () => options().map((o) => readText(o.element))
  const press = (init: KeyboardEventInit & { key: string }) => pressKey(field(), init)

  async function typeName(text: string) {
    field().focus()
    await typeText(app.wrapper, text)
    await flushPromises()
  }

  beforeEach(() => {
    app = mountApp()
  })
  afterEach(() => unmountApp(app))

  it('two typed letters list the names that start with them', async () => {
    await typeName('si')

    expect(names()).toContain('sin()')
    expect(names().every((name) => name.startsWith('si'))).toBe(true)
  })

  it('one typed letter lists nothing', async () => {
    await typeName('s')

    expect(list().exists()).toBe(false)
  })

  it('Down chooses the first name, and Tab inserts it', async () => {
    await typeName('si')
    const first = names()[0]

    press({ key: 'ArrowDown' })
    await flushPromises()
    expect(options()[0].attributes('aria-selected')).toBe('true')

    press({ key: 'Tab' })
    await flushPromises()

    expect(value()).toBe(first.replace(/\(\)$/, '('))
    expect(list().exists()).toBe(false)
  })

  it('Enter runs the line while no name is chosen', async () => {
    await typeName('si')

    press({ key: 'Enter' })
    await flushPromises()

    expect(list().exists()).toBe(false)
    expect(value()).toBe('')
    expect(app.wrapper.findAll('.entry').length).toBe(1)
  })

  it('Enter inserts a chosen name instead of running the line', async () => {
    await typeName('si')
    const first = names()[0]
    press({ key: 'ArrowDown' })

    press({ key: 'Enter' })
    await flushPromises()

    expect(app.wrapper.findAll('.entry')).toHaveLength(0)
    expect(value()).toBe(first.replace(/\(\)$/, '('))
  })

  it('Escape hides the names until the text changes', async () => {
    await typeName('si')

    press({ key: 'Escape' })
    await flushPromises()
    expect(list().exists()).toBe(false)

    await typeName('sin')
    expect(list().exists()).toBe(true)
  })

  it('clicking a name inserts it', async () => {
    await typeName('si')
    const target = options().find((option) => readText(option.element) === 'sin()')

    await target?.trigger('click')
    await flushPromises()

    expect(value()).toBe('sin(')
    expect(list().exists()).toBe(false)
  })
})
