import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import { PREVIEW_DELAY_MS } from '../../src/usePreview.ts'
import { useCalcStore } from '../../src/stores/calc.ts'
import { useSettingsStore } from '../../src/stores/settings.ts'
import { mountApp, pressKey, textarea, typeText, unmountApp, type MountedApp } from './mountApp.ts'

describe('App angle unit', () => {
  let app: MountedApp
  const toggle = () => app.wrapper.get('button.angle')
  const settings = () => useSettingsStore(app.pinia)
  const store = () => useCalcStore(app.pinia)

  async function submit(text: string) {
    await typeText(app.wrapper, text)
    pressKey(textarea(app.wrapper), { key: 'Enter' })
    await flushPromises()
  }

  async function openTab(name: string) {
    await app.wrapper.get(`[role=tab][aria-label=${name}]`).trigger('click')
    await flushPromises()
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    app = mountApp()
  })
  afterEach(() => {
    unmountApp(app)
    vi.useRealTimers()
  })

  it('the Calc input has a unit switch that flips radians and degrees', async () => {
    expect(toggle().text()).toBe('RAD')
    await toggle().trigger('click')
    expect(settings().angle).toBe('deg')
    expect(toggle().text()).toBe('DEG')
  })

  it('a calculation after the switch reads its trigonometric names in degrees', async () => {
    await toggle().trigger('click')
    await submit('sin(30)')
    expect(store().history.at(-1)?.numeric).toBe('0.5')
  })

  it('the preview refreshes when the switch flips', async () => {
    await typeText(app.wrapper, 'sin(30)')
    await vi.advanceTimersByTimeAsync(PREVIEW_DELAY_MS)
    await nextTick()
    expect(app.wrapper.find('.preview').text()).toContain('-0.98803162409286')
    await toggle().trigger('click')
    await nextTick()
    await vi.advanceTimersByTimeAsync(PREVIEW_DELAY_MS)
    await nextTick()
    expect(app.wrapper.find('.preview').text()).toContain('0.5')
  })

  it('the switch sits in the input dock on the Graph tab too', async () => {
    await openTab('Graph')
    await toggle().trigger('click')
    expect(settings().angle).toBe('deg')
  })

  it('the Settings tab has an Angle unit row that sets degrees', async () => {
    await openTab('Settings')
    const select = app.wrapper.findAll('select').find((s) => s.html().includes('Degrees'))
    if (!select) throw new Error('no angle unit select')
    await select.setValue('deg')
    expect(settings().angle).toBe('deg')
  })
})
