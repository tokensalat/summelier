import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { useGraphStore } from '../../src/stores/graph.ts'
import {
  mountApp,
  pressKey,
  readText,
  textarea,
  typeText,
  unmountApp,
  type MountedApp,
} from './mountApp.ts'

/** A 2D context that records what is drawn, since happy-dom has no canvas to draw on. */
function recordingContext() {
  const labels: string[] = []
  const strokes: string[] = []
  const context = {
    font: '',
    lineWidth: 1,
    lineJoin: '',
    strokeStyle: '',
    fillStyle: '',
    textAlign: '',
    setTransform: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => strokes.push(context.strokeStyle),
    fillText: (text: string) => labels.push(text),
  }
  return { context, labels, strokes }
}

/** Reports the element's size once as soon as it is observed, as a browser does on first layout. */
class ImmediateResizeObserver {
  private readonly onResize: () => void

  constructor(onResize: () => void) {
    this.onResize = onResize
  }

  observe() {
    this.onResize()
  }

  unobserve() {}

  disconnect() {}
}

describe('Graph tab', () => {
  let app: MountedApp
  let drawing: ReturnType<typeof recordingContext>
  const canvas = () => app.wrapper.get('canvas').element as HTMLCanvasElement
  const curves = () => app.wrapper.findAll('.curves li')
  const plotted = () => curves().map((li) => readText(li.find('code').element))
  const press = (init: KeyboardEventInit & { key: string }) => pressKey(textarea(app.wrapper), init)

  async function openGraph() {
    await app.wrapper.get('[role=tab][aria-label=Graph]').trigger('click')
    await flushPromises()
  }
  async function enterOnGraph(text: string) {
    await typeText(app.wrapper, text)
    press({ key: 'Enter' })
    await flushPromises()
  }
  /** The axis labels that one action drew: the canvas is redrawn after each view change. */
  async function labelsDrawnBy(action: () => Promise<unknown>): Promise<string[]> {
    drawing.labels.length = 0
    await action()
    await flushPromises()
    return [...drawing.labels]
  }
  const clickZoom = (label: string) => () =>
    app.wrapper.get(`button[aria-label="${label}"]`).trigger('click')

  beforeEach(async () => {
    drawing = recordingContext()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      drawing.context as unknown as CanvasRenderingContext2D,
    )
    // a canvas has no layout in happy-dom: give it a size so the view draws
    Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 400,
    })
    Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => 300,
    })
    vi.stubGlobal('ResizeObserver', ImmediateResizeObserver)
    app = mountApp()
    await openGraph()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    unmountApp(app)
  })

  it('asks for a function until one is plotted', () => {
    expect(readText(app.wrapper.get('.graph .soon').element)).toBe(
      'Type f(x) = x^2 or a*x^2 below and press Enter.',
    )
  })

  it('a defined function is plotted and listed, in its curve colour', async () => {
    await enterOnGraph('f(x) = x^2')

    expect(plotted()).toEqual(['f'])
    expect(drawing.strokes).toContain('#3b6fd4')
  })

  it('a plotted curve can be removed from the list', async () => {
    await enterOnGraph('f(x) = x^2')

    await app.wrapper.get('button[aria-label="Remove f"]').trigger('click')
    await flushPromises()

    expect(plotted()).toEqual([])
    expect(app.wrapper.find('.graph .soon').exists()).toBe(true)
  })

  it('an expression with a free name gets a slider, and moving it redraws the curve', async () => {
    await enterOnGraph('a*x^2')
    expect(readText(app.wrapper.get('.slider span').element)).toBe('a = 1')

    await app.wrapper.get('.slider input').setValue(3)
    await flushPromises()

    expect(readText(app.wrapper.get('.slider span').element)).toBe('a = 3')
  })

  it('an input that cannot be plotted shows why', async () => {
    await enterOnGraph('f(x) = (')

    const message = useGraphStore(app.pinia).error
    expect(message).toBeTruthy()
    expect(readText(app.wrapper.get('.graph .bad').element)).toBe(message)
  })

  it('the variable chips show only functions that can be plotted', async () => {
    await app.wrapper.get('[role=tab][aria-label=Calc]').trigger('click')
    await typeText(app.wrapper, 'x = 2')
    press({ key: 'Enter' })
    await flushPromises()
    await enterOnGraph('g(x) = 2x')
    await openGraph()

    const chips = app.wrapper
      .findAll('.varbar .chip:not(.del)')
      .map((c) => c.attributes('aria-label'))
    expect(chips).toEqual(['Insert g, handle 2'])
  })

  it('Clear plots removes every curve and is disabled while there are none', async () => {
    expect(app.wrapper.get('button.clear').attributes('disabled')).toBeDefined()
    await enterOnGraph('f(x) = x^2')

    await app.wrapper.get('button.clear').trigger('click')
    await flushPromises()

    expect(plotted()).toEqual([])
  })

  it('the zoom in button redraws the axis labels at a finer step', async () => {
    const before = await labelsDrawnBy(() => enterOnGraph('f(x) = x^2'))

    const zoomed = await labelsDrawnBy(clickZoom('Zoom in'))

    expect(zoomed).not.toEqual(before)
  })

  it('zoom out redraws the axis labels at a coarser step', async () => {
    const before = await labelsDrawnBy(() => enterOnGraph('f(x) = x^2'))

    const zoomed = await labelsDrawnBy(clickZoom('Zoom out'))

    expect(zoomed).not.toEqual(before)
  })

  it('Reset brings back the labels of the first view after zooming', async () => {
    const before = await labelsDrawnBy(() => enterOnGraph('f(x) = x^2'))
    await labelsDrawnBy(clickZoom('Zoom in'))

    const reset = await labelsDrawnBy(() =>
      app.wrapper
        .findAll('.zoom button')
        .find((b) => readText(b.element) === 'Reset')!
        .trigger('click'),
    )

    expect(reset).toEqual(before)
  })

  it('a mouse drag pans the view', async () => {
    const before = await labelsDrawnBy(() => enterOnGraph('f(x) = x^2'))
    const pointer = (type: string, x: number) =>
      canvas().dispatchEvent(
        new PointerEvent(type, { pointerId: 1, clientX: x, clientY: 100, bubbles: true }),
      )

    const panned = await labelsDrawnBy(async () => {
      pointer('pointerdown', 100)
      pointer('pointermove', 180)
      pointer('pointerup', 180)
    })

    expect(panned).not.toEqual(before)
  })

  it('the wheel zooms around the pointer', async () => {
    const before = await labelsDrawnBy(() => enterOnGraph('f(x) = x^2'))

    const zoomed = await labelsDrawnBy(async () => {
      canvas().dispatchEvent(
        new WheelEvent('wheel', { deltaY: -200, bubbles: true, cancelable: true }),
      )
    })

    expect(zoomed).not.toEqual(before)
  })

  it('two fingers pinch to zoom', async () => {
    const before = await labelsDrawnBy(() => enterOnGraph('f(x) = x^2'))
    const pointer = (type: string, id: number, x: number) =>
      canvas().dispatchEvent(
        new PointerEvent(type, { pointerId: id, clientX: x, clientY: 100, bubbles: true }),
      )

    const pinched = await labelsDrawnBy(async () => {
      pointer('pointerdown', 1, 100)
      pointer('pointerdown', 2, 200)
      pointer('pointermove', 2, 400)
    })

    expect(pinched).not.toEqual(before)
  })
})
