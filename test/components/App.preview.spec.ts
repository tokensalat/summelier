import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import { PREVIEW_DELAY_MS } from '../../src/usePreview.ts'
import { useCalcStore } from '../../src/stores/calc.ts'
import {
  mountApp,
  pressKey,
  textarea,
  typeKeys,
  typeText,
  unmountApp,
  type MountedApp,
} from './mountApp.ts'

describe('App live preview', () => {
  let app: MountedApp
  const field = () => textarea(app.wrapper)
  const preview = () => app.wrapper.find('.preview')
  const store = () => useCalcStore(app.pinia)

  // lets the debounce run out and Vue render what it set
  async function pause(ms: number = PREVIEW_DELAY_MS) {
    await vi.advanceTimersByTimeAsync(ms)
    await nextTick()
  }

  async function type(text: string) {
    field().focus()
    await typeText(app.wrapper, text)
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    app = mountApp()
  })
  afterEach(() => {
    unmountApp(app)
    vi.useRealTimers()
  })

  it('a valid input shows its value once typing pauses', async () => {
    await type('2+3')
    expect(preview().exists()).toBe(false)

    await pause()

    expect(preview().text()).toContain('5')
  })

  it('the input is typeset on the left and its result on the right, as in the history', async () => {
    await type('1/4')
    await pause()

    expect(preview().find('.in').exists()).toBe(true)
    expect(preview().find('.results .out').exists()).toBe(true)
    expect(preview().find('.out.num').text()).toContain('0.25')
  })

  it('a result that repeats the input shows no value line', async () => {
    await type('2+3')
    await pause()

    expect(preview().find('.out.num').exists()).toBe(false)
  })

  it('a definition shows its typeset input with no result beside it', async () => {
    await type('a = 1')
    await pause()

    expect(preview().find('.in').exists()).toBe(true)
    expect(preview().find('.results').exists()).toBe(false)
  })

  it('the preview holds no buttons, so it cannot be tapped into the input', async () => {
    await type('1/4')
    await pause()

    expect(preview().find('button').exists()).toBe(false)
  })

  it('the value waits out the full pause, not a shorter one', async () => {
    await type('2+3')

    await pause(PREVIEW_DELAY_MS - 1)
    expect(preview().exists()).toBe(false)

    await pause(1)
    expect(preview().exists()).toBe(true)
  })

  it('an incomplete input shows its typeset input with an empty box and no value', async () => {
    await type('2+')

    await pause()

    expect(preview().find('.in .katex').exists()).toBe(true)
    expect(preview().find('.results').exists()).toBe(false)
  })

  it('changing the text keeps the old value until the new one is ready', async () => {
    await type('2+3')
    await pause()

    await type('2+34')

    expect(preview().text()).toContain('5')
    await pause()
    expect(preview().text()).toContain('36')
  })

  it('an edit of the input with no preview keeps the old value shown', async () => {
    await type('2+3')
    await pause()

    await type('2+3e')
    await pause()

    expect(preview().text()).toContain('5')
  })

  it('an unrelated input with no preview clears the old value', async () => {
    await type('2+3')
    await pause()

    await type('"hello')
    await pause()

    expect(preview().exists()).toBe(false)
  })

  it('a value that grows keeps a panel scrolled to its end at the end', async () => {
    const screen = app.wrapper.get('.screen').element
    const scrollTo = vi.fn()
    Object.defineProperties(screen, {
      scrollHeight: { value: 1000, configurable: true },
      clientHeight: { value: 300, configurable: true },
      scrollTop: { value: 700, configurable: true },
    })
    screen.scrollTo = scrollTo
    await type('2+3')
    await pause()
    await flushPromises()
    scrollTo.mockClear()

    await type('2+3+4+5+6+7+8+9+10')
    await pause()
    await flushPromises()

    expect(scrollTo).toHaveBeenLastCalledWith(0, 1000)
  })

  it('emptying the input clears the value', async () => {
    await type('2+3')
    await pause()

    await type('')

    expect(preview().exists()).toBe(false)
  })

  it('a value that is still pending is dropped when the input is submitted', async () => {
    await type('2+3')

    pressKey(field(), { key: 'Enter' })
    await pause()

    expect(preview().exists()).toBe(false)
  })

  it('previewing leaves the history, variables, ans and storage alone', async () => {
    await type('x = 2')
    pressKey(field(), { key: 'Enter' })
    await flushPromises()
    const before = { history: store().history.length, vars: { ...store().vars }, ans: store().ans }
    const saved = localStorage.getItem('summelier:state')

    await type('x+3')
    await pause()

    expect(preview().exists()).toBe(true)
    expect(store().history).toHaveLength(before.history)
    expect(store().vars).toEqual(before.vars)
    expect(store().ans).toBe(before.ans)
    expect(localStorage.getItem('summelier:state')).toBe(saved)
  })

  it('Enter still runs the input and records it, and clears the preview', async () => {
    await type('2+3')
    await pause()

    pressKey(field(), { key: 'Enter' })
    await flushPromises()

    expect(store().history.map((e) => e.input)).toEqual(['2+3'])
    expect(store().history[0].numeric).toBe('5')
    expect(field().value).toBe('')
    expect(preview().exists()).toBe(false)
  })

  it('no value shows on the Graph tab', async () => {
    await type('x+1')
    await app.wrapper.get('[role=tab][aria-label=Graph]').trigger('click')

    await pause()

    expect(preview().exists()).toBe(false)
  })

  it('no value shows while a leader command waits', async () => {
    await typeKeys(field(), ',,')

    await type('2+3')
    await pause()

    expect(preview().exists()).toBe(false)
  })

  it('the value is the last child of the panel, under the entries', async () => {
    await type('x = 2')
    pressKey(field(), { key: 'Enter' })
    await type('2+3')
    await pause()

    const screen = app.wrapper.get('.screen').element
    expect(screen.lastElementChild?.classList.contains('preview')).toBe(true)
  })

  it('a value that appears keeps a panel scrolled to its end at the end', async () => {
    const screen = app.wrapper.get('.screen').element
    const scrollTo = vi.fn()
    Object.defineProperties(screen, {
      scrollHeight: { value: 1000, configurable: true },
      clientHeight: { value: 300, configurable: true },
      scrollTop: { value: 700, configurable: true },
    })
    screen.scrollTo = scrollTo
    await type('2+3')

    await pause()
    await flushPromises()

    expect(scrollTo).toHaveBeenLastCalledWith(0, 1000)
  })

  it('a value that appears keeps a panel scrolled up where it is', async () => {
    const screen = app.wrapper.get('.screen').element
    const scrollTo = vi.fn()
    Object.defineProperties(screen, {
      scrollHeight: { value: 1000, configurable: true },
      clientHeight: { value: 300, configurable: true },
      scrollTop: { value: 100, configurable: true },
    })
    screen.scrollTo = scrollTo
    await type('2+3')
    scrollTo.mockClear()

    await pause()

    expect(scrollTo).not.toHaveBeenCalled()
  })
  describe('when the variables or ans change under a shown value', () => {
    async function showValue(text: string) {
      await type(text)
      await pause()
      expect(preview().exists()).toBe(true)
    }

    it('a redefined variable is clear at once and then shows the new value', async () => {
      store().evaluate('a = 2')
      await showValue('a+1')
      expect(preview().text()).toContain('3')

      store().evaluate('a = 5')
      await nextTick()
      expect(preview().exists()).toBe(false)

      await pause()
      expect(preview().text()).toContain('6')
    })

    it('a deleted variable no longer shows its old value', async () => {
      store().evaluate('a = 2')
      await showValue('a+1')

      store().remove('a')
      await pause()

      expect(preview().find('.results').exists()).toBe(false)
    })

    it('clearing all variables no longer shows the old value', async () => {
      store().evaluate('a = 2')
      await showValue('a+1')

      store().clearVars()
      await pause()

      expect(preview().find('.results').exists()).toBe(false)
    })

    it('clearing the history, which removes ans, no longer shows a value that used it', async () => {
      store().evaluate('4')
      await showValue('ans+1')
      expect(preview().text()).toContain('5')

      store().clear()
      await pause()

      expect(preview().find('.results').exists()).toBe(false)
    })
  })
})
