import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { useCalcStore } from '../../src/stores/calc.ts'
import { mountApp, unmountApp, type MountedApp } from './mountApp.ts'

describe('App units', () => {
  let app: MountedApp
  const store = () => useCalcStore(app.pinia)

  beforeEach(() => {
    app = mountApp()
  })
  afterEach(() => {
    unmountApp(app)
  })

  it('a number times a bare unit letter shows its hint under the symbolic result', async () => {
    store().evaluate('3m')
    await nextTick()
    expect(app.wrapper.find('.results .hint').text()).toBe('Did you mean 3 @m?')
  })

  it('a unit written with @ shows no hint', async () => {
    store().evaluate('3 @m')
    await nextTick()
    expect(app.wrapper.find('.results .hint').exists()).toBe(false)
  })
})
