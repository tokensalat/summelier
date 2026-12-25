import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { useGraphStore } from '../../src/stores/graph.ts'
import { mountApp, pressKey, textarea, typeText, unmountApp, type MountedApp } from './mountApp.ts'

describe('Plot button on a command result', () => {
  let app: MountedApp
  const field = () => textarea(app.wrapper)
  const plotButton = (label: string) => app.wrapper.find(`button[aria-label="${label}"]`)
  const graphTab = () => app.wrapper.get('[role=tab][aria-label=Graph]')

  async function submit(text: string) {
    await typeText(app.wrapper, text)
    pressKey(field(), { key: 'Enter' })
    await flushPromises()
  }

  beforeEach(() => {
    app = mountApp()
  })
  afterEach(() => {
    unmountApp(app)
  })

  it('a command result offers a button that names the curves it plots', async () => {
    await submit('diff(x^2)')
    expect(plotButton('Plot x ^ 2 and 2 * x').exists()).toBe(true)
  })

  it('a frozen pi is named pi on its button', async () => {
    await submit('limit(pi*t, t, 1)')
    expect(plotButton('Plot pi * x').exists()).toBe(true)
  })

  it('an expression that is not a command offers no button', async () => {
    await submit('x^2 + 1')
    expect(app.wrapper.findAll('button').some((b) => b.text() === 'Plot')).toBe(false)
  })

  it('tapping it plots the curves on the Graph tab and leaves the input alone', async () => {
    await submit('diff(x^2)')
    await plotButton('Plot x ^ 2 and 2 * x').trigger('click')
    await flushPromises()

    expect(graphTab().attributes('aria-selected')).toBe('true')
    expect(useGraphStore(app.pinia).curves.map((c) => c.src)).toEqual(['x ^ 2', '2 * x'])
    expect(field().value).toBe('')
  })

  it('the plot button of an integral shades the area under the curve it plots', async () => {
    await submit('integrate(x^2, x, 0, 1)')
    await plotButton('Plot x ^ 2').trigger('click')
    await flushPromises()

    expect(useGraphStore(app.pinia).curves[0].area).toEqual({ from: '0', to: '1' })
  })

  it('the plot button of a solve hands its roots to the graph', async () => {
    await submit('solve(x = 30, x)')
    const spy = vi.spyOn(useGraphStore(app.pinia), 'plotResult')
    await plotButton('Plot (x) and 30').trigger('click')

    expect(spy).toHaveBeenCalledWith(['(x)', '30'], { roots: [30] })
  })

  it('tapping it again does not plot the same curves twice', async () => {
    await submit('diff(x^2)')
    await plotButton('Plot x ^ 2 and 2 * x').trigger('click')
    await app.wrapper.get('[role=tab][aria-label=Calc]').trigger('click')
    await plotButton('Plot x ^ 2 and 2 * x').trigger('click')
    await flushPromises()

    expect(useGraphStore(app.pinia).curves).toHaveLength(2)
  })
})
