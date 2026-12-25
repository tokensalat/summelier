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

const CURVE_COLOUR = '#3b6fd4'
type Point = [number, number]
interface Stroke {
  style: string
  points: Point[]
  dashed: boolean
  dashOffset: number
}
/** A marker dot: a filled circle, in the colour it was filled with. */
interface Dot {
  style: string
  centre: Point
}
/** A filled path: its colour, its opacity and its points. */
interface Fill {
  style: string
  alpha: number
  points: Point[]
}

/**
 * A 2D context that records what is drawn, since happy-dom has no canvas to draw on.
 * Labels are the axis texts; strokes keep the pixel points of every path.
 */
function recordingContext() {
  const labels: string[] = []
  const strokes: Stroke[] = []
  const dots: Dot[] = []
  const fills: Fill[] = []
  let path: Point[] = []
  let dash: number[] = []
  const savedStates: { dash: number[]; alpha: number }[] = []
  const context = {
    font: '',
    lineWidth: 1,
    lineJoin: '',
    strokeStyle: '',
    fillStyle: '',
    globalAlpha: 1,
    textAlign: '',
    setTransform: () => {},
    beginPath: () => {
      path = []
    },
    moveTo: (x: number, y: number) => path.push([x, y]),
    lineTo: (x: number, y: number) => path.push([x, y]),
    rect: () => {},
    clip: () => {},
    closePath: () => {},
    save: () => savedStates.push({ dash, alpha: context.globalAlpha }),
    restore: () => {
      const state = savedStates.pop()
      dash = state?.dash ?? []
      context.globalAlpha = state?.alpha ?? 1
    },
    lineDashOffset: 0,
    setLineDash: (segments: number[]) => {
      dash = segments
    },
    stroke: () =>
      strokes.push({
        style: context.strokeStyle,
        points: [...path],
        dashed: dash.length > 0,
        dashOffset: context.lineDashOffset,
      }),
    arc: (x: number, y: number) => dots.push({ style: context.fillStyle, centre: [x, y] }),
    fill: () =>
      fills.push({ style: context.fillStyle, alpha: context.globalAlpha, points: [...path] }),
    fillText: (text: string) => labels.push(text),
  }
  return { context, labels, strokes, dots, fills }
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

// the canvas is 400 x 300 CSS pixels, so its centre is (200, 150)
const CENTRE: Point = [200, 150]
const PIXELS_PER_UNIT = 40

/** Whether every point is on y = a*x^2, with x and y in world units from the first view's origin. */
function onParabola(points: Point[], a: number): boolean {
  return points.every(([px, py]) => {
    const x = (px - CENTRE[0]) / PIXELS_PER_UNIT
    const y = (CENTRE[1] - py) / PIXELS_PER_UNIT
    return Math.abs(y - a * x * x) < 1e-6
  })
}

describe('Graph tab', () => {
  let app: MountedApp
  let drawing: ReturnType<typeof recordingContext>
  const canvas = () => app.wrapper.get('canvas').element as HTMLCanvasElement
  const curves = () => app.wrapper.findAll('.curves li')
  const plotted = () => curves().map((li) => readText(li.find('code').element))
  const press = (init: KeyboardEventInit & { key: string }) => pressKey(textarea(app.wrapper), init)
  // a stubbed layout size of an element, put back after each test
  const restores: (() => void)[] = []
  function stubOffset(
    name: 'offsetHeight' | 'offsetTop' | 'offsetWidth',
    read: (el: HTMLElement) => number,
  ) {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get(this: HTMLElement) {
        return read(this)
      },
    })
    restores.push(() =>
      original
        ? Object.defineProperty(HTMLElement.prototype, name, original)
        : Reflect.deleteProperty(HTMLElement.prototype, name),
    )
  }
  // undo the stubs last-in first, so each restores the one it replaced
  afterEach(() =>
    restores
      .splice(0)
      .reverse()
      .forEach((restore) => restore()),
  )
  const dotCentre = (drawn: { dots: Dot[] }) => drawn.dots[0]?.centre

  async function openGraph() {
    await app.wrapper.get('[role=tab][aria-label=Graph]').trigger('click')
    await flushPromises()
  }
  async function enterOnGraph(text: string) {
    await typeText(app.wrapper, text)
    press({ key: 'Enter' })
    await flushPromises()
  }

  /** What one action drew: the axis labels, and the points of the curve (not the grid). */
  async function drawnBy(action: () => Promise<unknown>) {
    drawing.labels.length = 0
    drawing.strokes.length = 0
    drawing.dots.length = 0
    drawing.fills.length = 0
    await action()
    await flushPromises()
    const solid = drawing.strokes.filter((stroke) => !stroke.dashed)
    const curve = solid
      .filter((stroke) => stroke.style === CURVE_COLOUR)
      .flatMap((stroke) => stroke.points)
    const dashed = drawing.strokes.filter((stroke) => stroke.dashed)
    const tangents = dashed.map((s) => s.points)
    const dashOffsets = dashed.map((s) => s.dashOffset)
    return { labels: [...drawing.labels], curve, dots: [...drawing.dots], tangents, dashOffsets }
  }

  const zoomButton = (label: string) => app.wrapper.get(`button[aria-label="${label}"]`)
  const resetButton = () =>
    app.wrapper.findAll('.zoom button').find((b) => readText(b.element) === 'Reset')!
  const pointer = (type: string, id: number, x: number, y = 100) =>
    canvas().dispatchEvent(
      new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true }),
    )
  /** A wheel turn whose pointer sits at (x, y) on the canvas. */
  function wheel(deltaY: number, [x, y]: Point) {
    const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
    Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: y } })
    canvas().dispatchEvent(event)
  }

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

  it('a defined function is listed, and its curve is drawn through its points', async () => {
    const drawn = await drawnBy(() => enterOnGraph('f(x) = x^2'))

    expect(plotted()).toEqual(['f'])
    expect(drawn.curve.length).toBeGreaterThan(0)
    expect(onParabola(drawn.curve, 1)).toBe(true)
  })

  it('a plotted curve can be removed from the list', async () => {
    await enterOnGraph('f(x) = x^2')

    await app.wrapper.get('button[aria-label="Remove f"]').trigger('click')
    await flushPromises()

    expect(plotted()).toEqual([])
    expect(app.wrapper.find('.graph .soon').exists()).toBe(true)
  })

  it('an expression with a free name gets a slider, and moving it redraws the curve as a*x^2', async () => {
    await enterOnGraph('a*x^2')
    expect(readText(app.wrapper.get('.slider span').element)).toBe('a = 1')
    const before = await drawnBy(async () => {})
    expect(onParabola(before.curve, 1)).toBe(true)

    const after = await drawnBy(() => app.wrapper.get('.slider input').setValue(3))

    expect(readText(app.wrapper.get('.slider span').element)).toBe('a = 3')
    expect(onParabola(after.curve, 3)).toBe(true)
    expect(onParabola(after.curve, 1)).toBe(false)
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

  describe('integral shading and solve roots', () => {
    // the shades drawn: filled paths at less than full opacity, so the marker's dot is not one of them
    const shades = () => drawing.fills.filter((fill) => fill.alpha < 1)
    const plotIntegral = async (text: string, label: string) => {
      await app.wrapper.get('[role=tab][aria-label=Calc]').trigger('click')
      await typeText(app.wrapper, text)
      pressKey(textarea(app.wrapper), { key: 'Enter' })
      await flushPromises()
      await app.wrapper.get(`button[aria-label="${label}"]`).trigger('click')
      await flushPromises()
    }

    it('an integral shades the area from its lower to its upper bound under the curve', async () => {
      await plotIntegral('integrate(x^2, x, 0, 1)', 'Plot x ^ 2')

      expect(shades()).toHaveLength(1)
      const [shade] = shades()
      const xs = shade.points.map(([x]) => x)
      const ys = shade.points.map(([, y]) => y)
      // x 0 to 1 is pixels 200 to 240 on the first view, the axis at 150, the curve at 1 unit high
      expect(Math.min(...xs)).toBeCloseTo(200)
      expect(Math.max(...xs)).toBeCloseTo(240)
      expect(Math.max(...ys)).toBeCloseTo(150)
      expect(Math.min(...ys)).toBeCloseTo(110, 0)
    })

    it('a shade is drawn translucent, in the colour of its curve', async () => {
      await plotIntegral('integrate(x^2, x, 0, 1)', 'Plot x ^ 2')

      expect(shades()[0].style).toBe(CURVE_COLOUR)
      expect(shades()[0].alpha).toBeGreaterThan(0)
      expect(shades()[0].alpha).toBeLessThan(1)
    })

    it('a shade follows the zoom', async () => {
      await plotIntegral('integrate(x^2, x, 0, 1)', 'Plot x ^ 2')

      await drawnBy(() => zoomButton('Zoom in').trigger('click'))

      // zooming in by 1.5 about the centre moves x = 1 from pixel 240 to 260
      expect(Math.max(...shades()[0].points.map(([x]) => x))).toBeCloseTo(260)
    })

    it('a shade is removed with its curve', async () => {
      await plotIntegral('integrate(x^2, x, 0, 1)', 'Plot x ^ 2')

      drawing.fills.length = 0
      await app.wrapper.get('button[aria-label="Remove x ^ 2"]').trigger('click')
      await flushPromises()

      expect(shades()).toHaveLength(0)
    })

    it('a solve brings a root that is out of view into view', async () => {
      const before = await drawnBy(async () => {
        useGraphStore(app.pinia).plotResult(['x'])
      })
      expect(before.labels).not.toContain('30')

      const drawn = await drawnBy(async () => {
        useGraphStore(app.pinia).plotResult(['x'], { roots: [30] })
      })

      expect(drawn.labels).toContain('30')
    })

    it('a solve whose roots are in view leaves the view alone', async () => {
      await drawnBy(async () => {
        useGraphStore(app.pinia).plotResult(['x ^ 2', '1'])
      })

      // a view that moves is drawn again; one that stays is not, so nothing is labelled
      const drawn = await drawnBy(async () => {
        useGraphStore(app.pinia).plotResult(['x ^ 2', '1'], { roots: [-1, 1] })
      })

      expect(drawn.labels).toEqual([])
    })
  })

  describe('view', () => {
    // the first view: 40 px per unit, centred on the origin, so the grid steps by 2
    const FIRST_VIEW = ['-4', '-2', '2', '4', '-2', '2']

    it('the first view labels the axes every 2 units', async () => {
      const drawn = await drawnBy(() => enterOnGraph('f(x) = x^2'))

      expect(drawn.labels).toEqual(FIRST_VIEW)
    })

    it('Zoom in keeps the centre and labels every unit', async () => {
      await enterOnGraph('f(x) = x^2')

      const drawn = await drawnBy(() => zoomButton('Zoom in').trigger('click'))

      expect(drawn.labels).toEqual(['-3', '-2', '-1', '1', '2', '3', '-2', '-1', '1', '2'])
    })

    it('Zoom out keeps the centre and labels every 5 units', async () => {
      await enterOnGraph('f(x) = x^2')

      const drawn = await drawnBy(() => zoomButton('Zoom out').trigger('click'))

      expect(drawn.labels).toEqual(['-5', '5', '-5', '5'])
    })

    it('Reset brings back the first view', async () => {
      await enterOnGraph('f(x) = x^2')
      await drawnBy(() => zoomButton('Zoom in').trigger('click'))

      const drawn = await drawnBy(() => resetButton().trigger('click'))

      expect(drawn.labels).toEqual(FIRST_VIEW)
    })

    it('a wheel turn up zooms in, and the pointer stays on the same point', async () => {
      await enterOnGraph('f(x) = x^2')

      // the point at (300, 50) is the world point (2.5, 2.5); after a zoom it is still under the pointer
      const drawn = await drawnBy(async () => wheel(-200, [300, 50]))

      expect(drawn.labels).toEqual(['-2', '2', '4', '-2', '2'])
    })

    it('a wheel turn down zooms out around the centre', async () => {
      await enterOnGraph('f(x) = x^2')

      const drawn = await drawnBy(async () => wheel(200, CENTRE))

      expect(drawn.labels).toEqual(['-5', '5', '-5', '5'])
    })

    it('two fingers spread apart zoom in around their midpoint, not only pan', async () => {
      await enterOnGraph('f(x) = x^2')

      const drawn = await drawnBy(async () => {
        pointer('pointerdown', 1, 100)
        pointer('pointerdown', 2, 200)
        pointer('pointermove', 2, 400)
      })

      // spread 100 -> 300 is a factor of 3, anchored at the midpoint (250, 100)
      expect(drawn.labels).toEqual(['-0.5', '0.5', '1', '1.5', '2', '2.5', '0.5', '1', '1.5', '2'])
    })

    it('a single finger pans the view and does not zoom', async () => {
      await enterOnGraph('f(x) = x^2')

      const drawn = await drawnBy(async () => {
        pointer('pointerdown', 1, 100)
        pointer('pointermove', 1, 180, 100)
      })

      // 80 px to the right pans the centre 2 units left, and a level drag does not move it vertically
      expect(drawn.labels).toEqual(['-6', '-4', '-2', '2', '-2', '2'])
    })
  })

  describe('layout', () => {
    it('the plot holds the canvas first, with the function list and zoom laid over it', async () => {
      await enterOnGraph('f(x) = x^2')

      const plot = app.wrapper.get('.graph > .plot').element
      expect(plot.firstElementChild?.tagName).toBe('CANVAS')
      expect(plot.querySelector(':scope > ul.curves')).not.toBeNull()
      expect(plot.querySelector(':scope > .zoom')).not.toBeNull()
    })

    it('the error and empty messages are inside the plot, so they can be laid over it', async () => {
      expect(app.wrapper.find('.graph > .plot > .soon').exists()).toBe(true)

      await enterOnGraph('f(x) = (')

      expect(app.wrapper.find('.graph > .plot > .bad').exists()).toBe(true)
    })

    it('the sliders share one area, which holds each slider', async () => {
      await enterOnGraph('a*x^2 + p*x')

      const area = app.wrapper.get('.graph > .sliders')
      expect(area.findAll(':scope > .slider')).toHaveLength(2)
    })

    it('there is no sliders area while no function has a free name', async () => {
      await enterOnGraph('f(x) = x^2')

      expect(app.wrapper.find('.sliders').exists()).toBe(false)
    })
  })

  describe('function list', () => {
    // the row is 500 px wide inside a 400 px plot, so it can scroll sideways
    const list = () => app.wrapper.get('ul.curves').element as HTMLUListElement

    beforeEach(() => {
      Object.defineProperty(HTMLUListElement.prototype, 'scrollWidth', {
        configurable: true,
        get: () => 500,
      })
    })

    it('a newly added curve scrolls the row to show it', async () => {
      await enterOnGraph('f(x) = x^2')

      await enterOnGraph('g(x) = 2x')

      expect(list().scrollLeft).toBe(500)
    })

    it('removing a curve leaves the row where it is', async () => {
      await enterOnGraph('f(x) = x^2')
      await enterOnGraph('g(x) = 2x')
      list().scrollLeft = 0

      await app.wrapper.get('button[aria-label="Remove g"]').trigger('click')
      await flushPromises()

      expect(list().scrollLeft).toBe(0)
    })

    it('re-planning a curve leaves the row where it is', async () => {
      await enterOnGraph('a*x^2')
      list().scrollLeft = 0

      await app.wrapper.get('.slider input').setValue(3)
      await flushPromises()

      expect(list().scrollLeft).toBe(0)
    })
  })

  describe('slider swipe', () => {
    const sliderValueText = () => readText(app.wrapper.get('.slider span').element)
    const slider = () => app.wrapper.get('.slider input')

    it('a swipe that the browser cancels leaves the slider at the value it had before the press', async () => {
      await enterOnGraph('a*x^2')

      await slider().trigger('pointerdown')
      await slider().setValue(3)
      await slider().trigger('pointercancel')
      await flushPromises()

      expect(sliderValueText()).toBe('a = 1')
    })

    it('a press that is released keeps the value it was dragged to', async () => {
      await enterOnGraph('a*x^2')

      await slider().trigger('pointerdown')
      await slider().setValue(3)
      await slider().trigger('pointerup')
      await flushPromises()

      expect(sliderValueText()).toBe('a = 3')
    })
  })

  describe('graph tab marker', () => {
    const calc = () => app.wrapper.get('.calc')

    it('the app is marked on the Graph tab, so the phone layout can hide the variable bar', () => {
      expect(calc().classes()).toContain('on-graph')
    })

    it('the marker is gone on other tabs', async () => {
      await app.wrapper.get('[role=tab][aria-label=Calc]').trigger('click')
      await flushPromises()

      expect(calc().classes()).not.toContain('on-graph')
    })
  })

  describe('mouse drag', () => {
    it('a diagonal drag moves the view by the pointer distance in units', async () => {
      await enterOnGraph('f(x) = x^2')

      const drawn = await drawnBy(async () => {
        pointer('pointerdown', 1, 100, 100)
        pointer('pointermove', 1, 180, 140)
        pointer('pointerup', 1, 180, 140)
      })

      // 80 px right and 40 px down: the view centre moves 2 units left and 1 unit up
      expect(drawn.labels).toEqual(['-6', '-4', '-2', '2', '-2', '2', '4'])
    })

    it('moving the pointer after it is released does nothing', async () => {
      await enterOnGraph('f(x) = x^2')
      pointer('pointerdown', 1, 100, 100)
      pointer('pointermove', 1, 180, 140)
      pointer('pointerup', 1, 180, 140)
      await flushPromises()

      const drawn = await drawnBy(async () => pointer('pointermove', 1, 300, 10))

      expect(drawn.labels).toEqual([])
    })
  })

  describe('tangent', () => {
    // with f(x) = x^2 the curve passes through (1, 1), which is screen (240, 110), with slope 2
    const ON_CURVE: Point = [240, 110]
    const tap = ([x, y]: Point) => {
      pointer('pointerdown', 1, x, y)
      pointer('pointerup', 1, x, y)
    }
    const press = (key: string) => pressKey(canvas(), { key })
    /** Whether the points lie on the line through `anchor` with screen slope `-slope`, i.e. y = slope * x in world units. */
    const onLine = (points: Point[], [ax, ay]: Point, slope: number) =>
      points.every(([x, y]) => Math.abs(y - ay + slope * (x - ax)) < 1e-6)

    it('a selected point draws its tangent in the curve colour, dashed, through the point', async () => {
      await enterOnGraph('f(x) = x^2')

      const drawn = await drawnBy(async () => tap(ON_CURVE))

      expect(drawn.tangents).toHaveLength(1)
      expect(onLine(drawn.tangents[0], ON_CURVE, 2)).toBe(true)
    })

    it('the dashes of the tangent start at the point, so they stay on it as the plot moves', async () => {
      await enterOnGraph('f(x) = x^2')

      const drawn = await drawnBy(async () => tap(ON_CURVE))

      const [start, end] = drawn.tangents[0]
      const [dx, dy] = [end[0] - start[0], end[1] - start[1]]
      const along =
        ((ON_CURVE[0] - start[0]) * dx + (ON_CURVE[1] - start[1]) * dy) / Math.hypot(dx, dy)
      expect(drawn.dashOffsets[0]).toBeCloseTo(-along, 6)
    })

    it('the tangent is removed with the point', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      const drawn = await drawnBy(async () => press('Escape'))

      expect(drawn.tangents).toHaveLength(0)
    })

    it('the tangent moves with the point when an arrow key moves it', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      // one arrow step on this zoom is 0.1, so the point moves to x = 1.1 where the slope is 2.2
      const drawn = await drawnBy(async () => press('ArrowRight'))

      const [moved] = drawn.dots.map((d) => d.centre)
      expect(onLine(drawn.tangents[0], moved, 2.2)).toBe(true)
    })

    it('no tangent is drawn where the curve has a corner', async () => {
      await enterOnGraph('abs(x)')

      const drawn = await drawnBy(async () => tap([200, 150]))

      expect(app.wrapper.find('.point-label').exists()).toBe(true)
      expect(drawn.tangents).toHaveLength(0)
    })

    it('no tangent is drawn where the curve jumps, as floor does at an integer', async () => {
      await enterOnGraph('floor(x)')

      // floor(1) is 1, the top of the jump at x = 1
      const drawn = await drawnBy(async () => tap([240, 110]))

      expect(app.wrapper.find('.point-label').exists()).toBe(true)
      expect(drawn.tangents).toHaveLength(0)
    })
  })

  describe('trace', () => {
    // with f(x) = x^2 the curve passes through (1, 1), which is screen (240, 110)
    const ON_CURVE: Point = [240, 110]
    const FAR_AWAY: Point = [240, 200]
    const readout = () => app.wrapper.find('.graph > .plot > .point-label')
    const readoutText = () => readText(app.wrapper.get('.point-announce').element)
    const xField = () => readout().get('.point-x input')
    const placed = (axis: 'left' | 'top') => (readout().element as HTMLElement).style[axis]
    const tap = ([x, y]: Point) => {
      pointer('pointerdown', 1, x, y)
      pointer('pointerup', 1, x, y)
    }
    const press = (key: string) => pressKey(canvas(), { key })

    it('a tap near a curve places a marker on it, announced with x, y and slope', async () => {
      await enterOnGraph('f(x) = x^2')

      await drawnBy(async () => tap(ON_CURVE))

      expect(readoutText()).toBe('f: x = 1, y = 1, slope = 2')
      expect(app.wrapper.get('.point-announce').attributes('aria-live')).toBe('polite')
    })

    it('the label names the curve and shows x in a field, then y and slope', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      expect(readText(readout().get('.point-name').element)).toBe('f')
      expect((xField().element as HTMLInputElement).value).toBe('1')
      expect(readText(readout().get('.point-y').element)).toBe('y = 1')
      expect(readText(readout().get('.point-slope').element)).toBe('slope = 2')
      expect(xField().attributes('inputmode')).toBe('text')
      expect(xField().attributes('type')).toBe('text')
    })

    it('the label is beside the dot, below and to the right of it', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      expect(placed('left')).toBe('250px')
      expect(placed('top')).toBe('120px')
    })

    it('a label near the right edge flips to the left of its dot', async () => {
      await enterOnGraph('f(x) = x')
      stubOffset('offsetWidth', () => 80)
      stubOffset('offsetHeight', () => 40)

      // the dot is at (320, 30), and an 80 px label to its right would leave the 400 px plot
      tap([320, 30])
      await flushPromises()

      expect(placed('left')).toBe('230px')
      expect(placed('top')).toBe('40px')
    })

    it('a label near the bottom edge flips above its dot', async () => {
      await enterOnGraph('f(x) = x')
      stubOffset('offsetWidth', () => 80)
      stubOffset('offsetHeight', () => 40)

      // the dot is at (80, 270), and a 40 px label below it would leave the 300 px plot
      tap([80, 270])
      await flushPromises()

      expect(placed('left')).toBe('90px')
      expect(placed('top')).toBe('220px')
    })

    it('a point panned off the plot keeps its label inside the plot', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      // dragging the empty space 200 px right pans the dot off the right edge
      pointer('pointerdown', 1, 100, 250)
      pointer('pointermove', 1, 300, 250)
      pointer('pointerup', 1, 300, 250)
      await flushPromises()

      const left = parseFloat(placed('left'))
      const top = parseFloat(placed('top'))
      expect(left).toBeGreaterThanOrEqual(0)
      expect(left).toBeLessThanOrEqual(400)
      expect(top).toBeGreaterThanOrEqual(0)
      expect(top).toBeLessThanOrEqual(300)
    })

    it('a point where the curve has no y keeps its label in the plot, on the middle row', async () => {
      await enterOnGraph('1/x')
      press('Enter')
      await flushPromises()

      expect(readText(readout().get('.point-y').element)).toBe('y = undefined')
      expect(placed('top')).toBe('160px')
    })

    it('the remove button is labelled, and pressing it removes the point', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      const remove = readout().get('.point-remove')
      expect(remove.attributes('aria-label')).toBe('Remove point')
      expect(readText(remove.element)).toBe('×')
      await remove.trigger('click')
      await flushPromises()

      expect(readout().exists()).toBe(false)
      expect(readoutText()).toBe('')
    })

    it('a press on the label places and clears nothing', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      for (const type of ['pointerdown', 'pointerup']) {
        readout().element.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: 5, clientY: 5 }),
        )
      }
      await flushPromises()

      expect(readoutText()).toBe('f: x = 1, y = 1, slope = 2')
    })

    it('typing an x and pressing Enter moves the point to that exact x, not a snapped one', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      await xField().setValue('0.37')
      await xField().trigger('keydown', { key: 'Enter' })
      await flushPromises()

      expect(readoutText()).toBe('f: x = 0.37, y = 0.137, slope = 0.74')
    })

    it('leaving the x field commits the typed x', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      await xField().setValue('-2')
      await xField().trigger('blur')
      await flushPromises()

      expect(readoutText()).toBe('f: x = -2, y = 4, slope = -4')
    })

    it('an empty or invalid x is reverted, and the point stays where it was', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      for (const text of ['', 'abc']) {
        await xField().setValue(text)
        await xField().trigger('keydown', { key: 'Enter' })
        await flushPromises()

        expect((xField().element as HTMLInputElement).value).toBe('1')
        expect(readoutText()).toBe('f: x = 1, y = 1, slope = 2')
      }
    })

    it('an x typed off the view pans the view so the point is on screen in x and y', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      // x = 10 gives y = 100: far off both edges, so the view centres on (10, 100)
      const drawn = await drawnBy(async () => {
        await xField().setValue('10')
        await xField().trigger('keydown', { key: 'Enter' })
      })

      expect(drawn.dots).toEqual([{ style: CURVE_COLOUR, centre: [200, 150] }])
    })

    it('pressing the remove button does not move focus, so an unentered x is not committed first', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      const remove = readout().get('.point-remove').element
      const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
      const mouse = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      remove.dispatchEvent(down)
      remove.dispatchEvent(mouse)

      expect(down.defaultPrevented).toBe(true)
      expect(mouse.defaultPrevented).toBe(true)
    })

    it('leaving the x field without an edit keeps the exact x, not the text it shows', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()
      await xField().setValue('0.37')
      await xField().trigger('keydown', { key: 'Enter' })
      // zoomed out, the field shows 0.4 for x = 0.37
      for (let step = 0; step < 10; step++) await zoomButton('Zoom out').trigger('click')
      await xField().trigger('blur')
      await flushPromises()

      const drawn = await drawnBy(() => resetButton().trigger('click'))

      expect(dotCentre(drawn)![0]).toBeCloseTo(214.8, 5)
    })

    it('a typed x that shows the same text as the point is still committed', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()
      await xField().setValue('0.01')
      await xField().trigger('keydown', { key: 'Enter' })
      // zoomed out, the field shows 0 for x = 0.01, which is the text that is typed next
      for (let step = 0; step < 10; step++) await zoomButton('Zoom out').trigger('click')
      await xField().setValue('0')
      await xField().trigger('blur')
      await flushPromises()

      const drawn = await drawnBy(() => resetButton().trigger('click'))

      expect(dotCentre(drawn)![0]).toBeCloseTo(200, 5)
    })

    it('a tap on a fixed step lands on the nearest grid point the curve is drawn at', async () => {
      await enterOnGraph('1/x')
      await app.wrapper.get('select.step-select').setValue('1')

      // the tap is on 1/x at x = 0.4; a step of 1 would snap it to 0, where 1/x is undefined, so the point goes to 1
      await drawnBy(async () => tap([216, 50]))

      expect(Number((xField().element as HTMLInputElement).value)).toBe(1)
    })

    it('a tap on a fixed step is on the grid even when the tap reach would not reach it', async () => {
      await enterOnGraph('f(x) = x')
      await app.wrapper.get('select.step-select').setValue('1')

      // the tap is on y = x at x = 0.5; a step of 1 puts the point at x = 0 or 1, both 0.5 away, and 0 comes first
      tap([220, 130])
      await flushPromises()

      expect(readoutText()).toBe('f: x = 0, y = 0, slope = 1')
    })

    // on f(x) = x^2 the tap at (1.3, 1.69) is placed by Auto at 1.4, which is off the step of 1
    const NEAR_CURVE: Point = [252, 82]

    it('choosing a fixed step moves the point already placed onto the grid', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(NEAR_CURVE)
      await flushPromises()
      expect(readoutText()).toBe('f: x = 1.4, y = 1.96, slope = 2.8')

      await app.wrapper.get('select.step-select').setValue('1')
      await flushPromises()

      expect(readoutText()).toBe('f: x = 1, y = 1, slope = 2')
    })

    it('choosing Auto leaves the point where it is', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(NEAR_CURVE)
      await flushPromises()
      await app.wrapper.get('select.step-select').setValue('1')
      await flushPromises()
      await app.wrapper.get('select.step-select').setValue('auto')
      await flushPromises()

      expect(readoutText()).toBe('f: x = 1, y = 1, slope = 2')
    })

    it('a drag on a fixed step never drops the point where the curve is not drawn', async () => {
      await enterOnGraph('1/x')
      await app.wrapper.get('select.step-select').setValue('1')
      tap(ON_CURVE)
      await flushPromises()

      // dragging left from x = 1 to x = 0.4 passes the undrawn x = 0; the point stays on the drawn 1
      pointer('pointerdown', 1, 240, 110)
      pointer('pointermove', 1, 230, 110)
      pointer('pointermove', 1, 216, 110)
      pointer('pointerup', 1, 216, 110)
      await flushPromises()

      expect(readoutText()).toBe('1/x: x = 1, y = 1, slope = -1')
    })

    it('a drag that starts with an unentered x carries on from the x the field commits', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      await xField().setValue('2')
      pointer('pointerdown', 1, 240, 110)
      // a press on the canvas moves focus out of the field, which commits its text
      await xField().trigger('blur')
      pointer('pointermove', 1, 280, 110)
      pointer('pointerup', 1, 280, 110)
      await flushPromises()

      expect(readoutText()).toBe('f: x = 3, y = 9, slope = 6')
    })

    it('the arrow keys and Escape in the x field leave the point alone', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      const arrow = pressKey(xField().element, { key: 'ArrowRight' })
      pressKey(xField().element, { key: 'Escape' })
      await flushPromises()

      expect(arrow.defaultPrevented).toBe(false)
      expect(readoutText()).toBe('f: x = 1, y = 1, slope = 2')
      expect(readout().exists()).toBe(true)
    })

    describe('x step', () => {
      const select = () => app.wrapper.get<HTMLSelectElement>('select.step-select')
      const choose = (value: string) => select().setValue(value)
      beforeEach(() => enterOnGraph('f(x) = x^2'))

      it('the step is a labelled select, on Auto at first, with the fixed steps', () => {
        expect(readText(app.wrapper.get('.x-step').element)).toMatch(/^x step/)
        expect(select().element.value).toBe('auto')
        expect(
          select()
            .findAll('option')
            .map((o) => readText(o.element)),
        ).toEqual(['Auto', '1', '0.5', '0.1', '0.01'])
      })

      it('choosing a step is kept in the graph store', async () => {
        await choose('0.5')

        expect(useGraphStore(app.pinia).step).toBe(0.5)
      })

      it('a tap snaps the point to the chosen step', async () => {
        await choose('0.5')

        // the nearest point of the curve to this tap is at x = 0.93, which the 0.5 step takes to 1
        const drawn = await drawnBy(async () => tap([242, 118]))

        expect(dotCentre(drawn)).toEqual(ON_CURVE)
      })

      it('the arrow keys move the point one chosen step', async () => {
        await choose('0.5')
        press('Enter')
        await flushPromises()

        press('ArrowRight')
        await flushPromises()

        expect(readoutText()).toBe('f: x = 0.5, y = 0.25, slope = 1')
      })
    })

    it('the marker is a dot in the curve colour on the curve', async () => {
      await enterOnGraph('f(x) = x^2')

      const drawn = await drawnBy(async () => tap(ON_CURVE))

      expect(drawn.dots).toEqual([{ style: CURVE_COLOUR, centre: ON_CURVE }])
    })

    it('a tap far from every curve places no marker', async () => {
      await enterOnGraph('f(x) = x^2')

      tap(FAR_AWAY)
      await flushPromises()

      expect(readout().exists()).toBe(false)
    })

    it('a tap on empty space dismisses the marker', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      tap(FAR_AWAY)
      await flushPromises()

      expect(readout().exists()).toBe(false)
    })

    it('a press that moves past a tap pans the view and places no marker', async () => {
      await enterOnGraph('f(x) = x^2')

      pointer('pointerdown', 1, 240, 110)
      pointer('pointermove', 1, 260, 110)
      pointer('pointerup', 1, 260, 110)
      await flushPromises()

      expect(readout().exists()).toBe(false)
    })

    it('a tap that ends a pinch places no marker', async () => {
      await enterOnGraph('f(x) = x^2')

      pointer('pointerdown', 1, 240, 110)
      pointer('pointerdown', 2, 300, 300)
      pointer('pointerup', 1, 240, 110)
      pointer('pointerup', 2, 300, 300)
      await flushPromises()

      expect(readout().exists()).toBe(false)
    })

    it('a drag that starts on the marker slides it along the curve', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      pointer('pointerdown', 1, 240, 110)
      pointer('pointermove', 1, 280, 110)
      pointer('pointerup', 1, 280, 110)
      await flushPromises()

      expect(readoutText()).toBe('f: x = 2, y = 4, slope = 4')
    })

    it('a drag that starts away from the marker pans and leaves the marker', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      pointer('pointerdown', 1, 100, 250)
      pointer('pointermove', 1, 180, 250)
      pointer('pointerup', 1, 180, 250)
      await flushPromises()

      expect(readoutText()).toBe('f: x = 1, y = 1, slope = 2')
    })

    it('the marker follows slider changes', async () => {
      await enterOnGraph('a*x^2')
      tap(ON_CURVE)
      await flushPromises()

      await app.wrapper.get('.slider input').setValue(3)
      await flushPromises()

      expect(readoutText()).toBe('a*x^2: x = 1, y = 3, slope = 6')
    })

    it('zoom keeps the marker at its x, and its dot moves to the curve', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      const drawn = await drawnBy(() => zoomButton('Zoom in').trigger('click'))

      // zoomed 1.5x about the centre (200, 150): x = 1 is now screen 260 and y = 1 is screen 90
      expect(readoutText()).toBe('f: x = 1, y = 1, slope = 2')
      expect(drawn.dots).toEqual([{ style: CURVE_COLOUR, centre: [260, 90] }])
    })

    it('removing the marked curve removes the marker and does not move it to the next curve', async () => {
      await enterOnGraph('f(x) = x^2')
      await enterOnGraph('g(x) = 2x')
      tap(ON_CURVE)
      await flushPromises()

      await app.wrapper.get('button[aria-label="Remove f"]').trigger('click')
      const drawn = await drawnBy(async () => {})

      expect(readout().exists()).toBe(false)
      expect(drawn.dots).toEqual([])
    })

    it('Enter starts a marker at the view centre on the first curve', async () => {
      await enterOnGraph('f(x) = x^2')

      press('Enter')
      await flushPromises()

      expect(readoutText()).toBe('f: x = 0, y = 0, slope = 0')
    })

    it('the arrow keys move the marker a few pixels, and Escape removes it', async () => {
      await enterOnGraph('f(x) = x^2')
      press('Enter')
      await flushPromises()

      press('ArrowRight')
      await flushPromises()
      expect(readoutText()).toBe('f: x = 0.1, y = 0.01, slope = 0.2')

      press('Escape')
      await flushPromises()
      expect(readout().exists()).toBe(false)
    })

    it('the arrow keys and Escape do nothing without a marker', async () => {
      await enterOnGraph('f(x) = x^2')

      press('ArrowLeft')
      press('Escape')
      await flushPromises()

      expect(readout().exists()).toBe(false)
    })

    it('the canvas can take the keyboard focus', () => {
      expect(canvas().getAttribute('tabindex')).toBe('0')
    })

    it('a tap lands on the curve at the pixel tapped, even with a 1px canvas border', async () => {
      await enterOnGraph('f(x) = x^2')
      // the border-box starts one pixel before the content, so the content's (240, 110) is client (241, 111)
      Object.defineProperty(HTMLCanvasElement.prototype, 'clientLeft', {
        configurable: true,
        get: () => 1,
      })
      Object.defineProperty(HTMLCanvasElement.prototype, 'clientTop', {
        configurable: true,
        get: () => 1,
      })
      try {
        const drawn = await drawnBy(async () => tap([241, 111]))

        expect(drawn.dots).toEqual([{ style: CURVE_COLOUR, centre: ON_CURVE }])
        expect(readoutText()).toBe('f: x = 1, y = 1, slope = 2')
      } finally {
        Reflect.deleteProperty(HTMLCanvasElement.prototype, 'clientLeft')
        Reflect.deleteProperty(HTMLCanvasElement.prototype, 'clientTop')
      }
    })

    it('where y is undefined the readout shows undefined and there is no dot', async () => {
      await enterOnGraph('1/x')

      const drawn = await drawnBy(async () => press('Enter'))

      expect(readoutText()).toBe('1/x: x = 0, y = undefined')
      expect(drawn.dots).toEqual([])
    })
  })

  describe('trace gestures', () => {
    const readout = () => app.wrapper.find('.graph > .plot > .point-label')
    // with f(x) = x^2 the curve passes through (1, 1), which is screen (240, 110)
    const ON_CURVE: Point = [240, 110]
    const readoutText = () => readText(app.wrapper.get('.point-announce').element)
    const tap = ([x, y]: Point) => {
      pointer('pointerdown', 1, x, y)
      pointer('pointerup', 1, x, y)
    }
    const press = (key: string) => pressKey(canvas(), { key })

    it('a tap places the marker at the curve x nearest the tap, snapped to the Auto step', async () => {
      await enterOnGraph('f(x) = x^2')

      // screen (242, 118) is world (1.05, 0.8); the curve is nearest at x = 0.93, which Auto (0.2) takes to 1
      const drawn = await drawnBy(async () => tap([242, 118]))

      expect(dotCentre(drawn)).toEqual(ON_CURVE)
    })

    it('a press on the marker that does not move is a tap, and places the marker again', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      const drawn = await drawnBy(async () => tap([244, 110]))

      // the curve is nearest the tap at about x = 1.02, which the Auto step takes back to 1
      expect(dotCentre(drawn)).toEqual(ON_CURVE)
    })

    it('a press that wobbles within the slop is still a tap, at the point it began', async () => {
      await enterOnGraph('f(x) = x^2')

      pointer('pointerdown', 1, 240, 110)
      pointer('pointermove', 1, 243, 110)
      pointer('pointerup', 1, 243, 110)
      await flushPromises()

      expect(readoutText()).toBe('f: x = 1, y = 1, slope = 2')
    })

    it('no pan happens until the press passes the tap slop', async () => {
      await enterOnGraph('f(x) = x^2')

      const drawn = await drawnBy(async () => {
        pointer('pointerdown', 1, 100, 250)
        pointer('pointermove', 1, 104, 250)
      })

      expect(drawn.labels).toEqual([])
    })

    it('a drag on the marker keeps the grab offset, so the marker moves by the drag', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      // grabbed 10 px right of the dot; a 40 px drag moves the marker 1 unit, not onto the pointer
      pointer('pointerdown', 1, 250, 110)
      pointer('pointermove', 1, 290, 110)
      pointer('pointerup', 1, 290, 110)
      await flushPromises()

      expect(readoutText()).toBe('f: x = 2, y = 4, slope = 4')
    })

    it('a slow drag adds up its small moves, so the point gets past a snap line', async () => {
      await enterOnGraph('f(x) = x^2')
      await app.wrapper.get('select.step-select').setValue('0.5')
      tap(ON_CURVE)
      await flushPromises()

      // each 4 px move is 0.1 unit; snapping each move alone would leave the point at 1
      pointer('pointerdown', 1, 240, 110)
      for (const x of [248, 252, 256, 260]) pointer('pointermove', 1, x, 110)
      pointer('pointerup', 1, 260, 110)
      await flushPromises()

      expect(readoutText()).toBe('f: x = 1.5, y = 2.25, slope = 3')
    })

    it('after a pinch, one finger pans and does not slide the marker', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      pointer('pointerdown', 1, 240, 110)
      pointer('pointerdown', 2, 300, 300)
      pointer('pointerup', 2, 300, 300)
      pointer('pointermove', 1, 280, 110)
      await flushPromises()

      expect(readoutText()).toBe('f: x = 1, y = 1, slope = 2')
    })

    it('Enter moves the marker to the next drawable curve at the same x, and wraps round', async () => {
      await enterOnGraph('f(x) = x^2')
      await enterOnGraph('g(x) = 2x')
      press('Enter')
      await flushPromises()

      press('Enter')
      await flushPromises()
      expect(readoutText()).toBe('g: x = 0, y = 0, slope = 2')

      press('Enter')
      await flushPromises()
      expect(readoutText()).toBe('f: x = 0, y = 0, slope = 0')
    })

    it('an arrow key that moves the marker off screen pans the view to keep it in view', async () => {
      await enterOnGraph('f(x) = x')
      press('Enter')
      await flushPromises()

      // 60 steps of 0.1 move the marker to x = 6, past the 5 units either side of the centre
      const drawn = await drawnBy(async () => {
        for (let step = 0; step < 60; step++) press('ArrowRight')
      })

      const [x] = dotCentre(drawn)!
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(400)
    })

    it('a tap 8 px beside a steep curve hits it', async () => {
      await enterOnGraph('100*x')

      // at y = 0 the curve 100x is at x = 0, so screen x 208 is 8 px beside it
      tap([208, 150])
      await flushPromises()

      expect(readout().exists()).toBe(true)
    })
  })

  describe('special points', () => {
    // with f(x) = x^2 - 1 the zeros are at x = -1 and 1, screen (160, 150) and (240, 150); the maximum of -x^2 + 1 is at (0, 1)
    const readout = () => app.wrapper.find('.graph > .plot > .point-label')
    const readoutText = () => readText(app.wrapper.get('.point-announce').element)
    const tap = ([x, y]: Point) => {
      pointer('pointerdown', 1, x, y)
      pointer('pointerup', 1, x, y)
    }
    const pressShift = (key: string) => pressKey(canvas(), { key, shiftKey: true })
    const press = (key: string) => pressKey(canvas(), { key })
    /** The marks are found once the view has settled, a moment after it last moved. */
    const settle = () => new Promise((resolve) => setTimeout(resolve, 200))

    it('a tap on a zero selects it, and the label names it with its x and y', async () => {
      await enterOnGraph('f(x) = x^2 - 1')
      await settle()

      await drawnBy(async () => tap([240, 150]))

      expect(readoutText()).toBe('Zero of f: x = 1, y = 0, slope = 2')
      expect(readText(readout().get('.point-name').element)).toBe('Zero of f')
    })

    it('Shift+Right selects the next special point to the right, and Shift+Left goes back', async () => {
      await enterOnGraph('f(x) = -x^2 + 1')
      await settle()

      pressShift('ArrowRight')
      await flushPromises()
      expect(readoutText()).toBe('Zero of f: x = 1, y = 0, slope = -2')

      pressShift('ArrowLeft')
      await flushPromises()
      expect(readoutText()).toMatch(/^Maximum of f: x = 0, y = 1/)
    })

    it('a special point moved by an arrow key is an ordinary point again', async () => {
      await enterOnGraph('f(x) = x^2 - 1')
      await settle()
      pressShift('ArrowRight')
      await flushPromises()

      press('ArrowRight')
      await flushPromises()

      expect(readoutText().startsWith('f: x = ')).toBe(true)
    })

    it('an intersection is selected by a tap and names both curves', async () => {
      await enterOnGraph('f(x) = x^2 - 2')
      await enterOnGraph('g(x) = x')
      await settle()

      await drawnBy(async () => tap([280, 70]))

      expect(readoutText()).toMatch(/^Intersection of f and g: x = 2, y = 2/)
    })

    it('the marks follow a slider, which moves the zero', async () => {
      await enterOnGraph('a*x - 2')
      await settle()
      await app.wrapper.get('.slider input').setValue(2)
      await settle()

      pressShift('ArrowRight')
      await flushPromises()

      expect(readoutText()).toMatch(/^Zero of a\*x - 2: x = 1, y = 0/)
    })

    it('a curve too dense to read has no marks, so Shift+Right selects nothing', async () => {
      await enterOnGraph('sin(50*x)')
      await settle()

      pressShift('ArrowRight')
      await flushPromises()

      expect(readout().exists()).toBe(false)
    })

    it('a tap 15px from a zero, on a curve nearer than that, selects the curve and not the zero', async () => {
      await enterOnGraph('f(x) = x')
      await settle()

      await drawnBy(async () => tap([215, 150]))

      expect(readoutText().startsWith('f: x = ')).toBe(true)
    })

    it('redefining a curve drops the special label, which then names the plain point', async () => {
      await enterOnGraph('f(x) = x^2 - 1')
      await settle()
      await drawnBy(async () => tap([240, 150]))
      expect(readoutText()).toMatch(/^Zero of f/)

      await enterOnGraph('f(x) = x^2 - 4')

      expect(readoutText()).toMatch(/^f: x = 1, y = -3/)
    })

    it('a slider that moves a curve leaves no stale mark for Shift+Right to select', async () => {
      await enterOnGraph('a*x - 2')
      await settle()
      await app.wrapper.get('.slider input').setValue(2)

      pressShift('ArrowRight')
      await flushPromises()

      expect(readout().exists() && readoutText().startsWith('Zero')).toBe(false)
    })

    it('Shift+Right steps through marks that lie in the same place, one by one', async () => {
      await enterOnGraph('f(x) = x^3 - 4*x')
      await enterOnGraph('g(x) = x/2')
      await settle()

      await drawnBy(async () => tap([200, 150]))
      const names = [readoutText()]
      pressShift('ArrowRight')
      await flushPromises()
      names.push(readoutText())
      pressShift('ArrowRight')
      await flushPromises()
      names.push(readoutText())

      expect(new Set(names.map((n) => n.split(':')[0])).size).toBe(3)
      for (const name of names) expect(name).toMatch(/: x = 0, y = 0/)
    })

    it('a repeated tap on the same spot cycles the marks there', async () => {
      await enterOnGraph('f(x) = x^3 - 4*x')
      await enterOnGraph('g(x) = x/2')
      await settle()

      await drawnBy(async () => tap([200, 150]))
      const first = readoutText()
      await drawnBy(async () => tap([200, 150]))

      expect(readoutText()).not.toBe(first)
      expect(readoutText()).toMatch(/: x = 0, y = 0/)
    })

    it('a smooth maximum is labelled with slope 0', async () => {
      await enterOnGraph('f(x) = -x^2 + 1')
      await settle()

      await drawnBy(async () => tap([200, 110]))

      expect(readoutText()).toBe('Maximum of f: x = 0, y = 1, slope = 0')
    })

    it('a corner maximum has no slope to label', async () => {
      await enterOnGraph('f(x) = 1 - abs(x)')
      await settle()

      await drawnBy(async () => tap([200, 110]))

      expect(readoutText()).toBe('Maximum of f: x = 0, y = 1')
    })

    it('zooming out finds the marks of the wider view', async () => {
      await enterOnGraph('f(x) = x - 30')
      await settle()
      pressShift('ArrowRight')
      await flushPromises()
      expect(readout().exists()).toBe(false)

      for (let zoom = 0; zoom < 5; zoom++) await zoomButton('Zoom out').trigger('click')
      await settle()
      pressShift('ArrowRight')
      await flushPromises()

      expect(readoutText()).toMatch(/^Zero of f: x = 30, y = 0/)
    })

    it('after a zoom, Shift+Right still steps to the next mark in the same place', async () => {
      await enterOnGraph('f(x) = x^3 - 4*x')
      await enterOnGraph('g(x) = x/2')
      await settle()
      await drawnBy(async () => tap([200, 150]))
      const first = readoutText()
      await drawnBy(() => zoomButton('Zoom in').trigger('click'))
      await settle()

      pressShift('ArrowRight')
      await flushPromises()

      expect(readoutText()).not.toBe(first)
      expect(readoutText()).toMatch(/: x = 0, y = 0/)
    })

    it('after a zoom, a repeated tap still cycles the marks in the same place', async () => {
      await enterOnGraph('f(x) = x^3 - 4*x')
      await enterOnGraph('g(x) = x/2')
      await settle()
      await drawnBy(async () => tap([200, 150]))
      const first = readoutText()
      await drawnBy(() => zoomButton('Zoom in').trigger('click'))
      await settle()

      await drawnBy(async () => tap([200, 150]))

      expect(readoutText()).not.toBe(first)
      expect(readoutText()).toMatch(/: x = 0, y = 0/)
    })
  })

  describe('Show switches', () => {
    // with f(x) = x^2 - 1 the zero at x = 1 is screen (240, 150); with f(x) = x^2 the curve passes (1, 1) at (240, 110)
    const ZERO: Point = [240, 150]
    const ON_CURVE: Point = [240, 110]
    const settle = () => new Promise((resolve) => setTimeout(resolve, 200))
    const tap = ([x, y]: Point) => {
      pointer('pointerdown', 1, x, y)
      pointer('pointerup', 1, x, y)
    }
    const pressShift = (key: string) => pressKey(canvas(), { key, shiftKey: true })
    const enter = () => pressKey(canvas(), { key: 'Enter' })
    const readout = () => app.wrapper.find('.graph > .plot > .point-label')
    const readoutText = () => readText(app.wrapper.get('.point-announce').element)
    const shades = () => drawing.fills.filter((fill) => fill.alpha < 1)
    const switchFor = (label: string) =>
      app.wrapper
        .findAll('.show label')
        .find((l) => readText(l.element) === label)!
        .get('input')
    const setSwitch = async (label: string, on: boolean) => {
      await switchFor(label).setValue(on)
      await flushPromises()
    }
    const plotIntegral = async (text: string, label: string) => {
      await app.wrapper.get('[role=tab][aria-label=Calc]').trigger('click')
      await typeText(app.wrapper, text)
      pressKey(textarea(app.wrapper), { key: 'Enter' })
      await flushPromises()
      await app.wrapper.get(`button[aria-label="${label}"]`).trigger('click')
      await flushPromises()
      await openGraph()
    }

    it('a Show control on the plot holds three checkboxes, all checked on a fresh graph', () => {
      expect(
        app.wrapper.get('.graph > .plot > .zoom > .show > summary').attributes('aria-label'),
      ).toBe('Show on graph')
      const labels = app.wrapper.findAll('.show label').map((l) => readText(l.element))
      expect(labels).toEqual(['Points', 'Tangent', 'Areas'])
      for (const label of labels) {
        expect(switchFor(label).attributes('type')).toBe('checkbox')
        expect((switchFor(label).element as HTMLInputElement).checked).toBe(true)
      }
    })

    it('unchecking Areas removes the shade, and checking it again brings it back', async () => {
      await plotIntegral('integrate(x^2, x, 0, 1)', 'Plot x ^ 2')
      expect(shades()).toHaveLength(1)

      drawing.fills.length = 0
      await setSwitch('Areas', false)
      expect(shades()).toHaveLength(0)

      await setSwitch('Areas', true)
      expect(shades()).toHaveLength(1)
    })

    it('unchecking Tangent removes the tangent line but keeps the slope in the label', async () => {
      await enterOnGraph('f(x) = x^2')
      tap(ON_CURVE)
      await flushPromises()

      const drawn = await drawnBy(() => setSwitch('Tangent', false))

      expect(drawn.tangents).toHaveLength(0)
      expect(readText(readout().get('.point-slope').element)).toBe('slope = 2')
    })

    it('unchecking Points names a selected zero as the curve, not as a zero', async () => {
      await enterOnGraph('f(x) = x^2 - 1')
      await settle()
      tap(ZERO)
      await flushPromises()
      expect(readoutText()).toMatch(/^Zero of f: x = 1/)

      await setSwitch('Points', false)

      expect(readText(readout().get('.point-name').element)).toBe('f')
      expect(readoutText()).toMatch(/^f: x = 1, y = 0/)
    })

    it('with Points off a tap on a zero places an ordinary point', async () => {
      await enterOnGraph('f(x) = x^2 - 1')
      await setSwitch('Points', false)
      await settle()

      tap(ZERO)
      await flushPromises()

      expect(readoutText()).toMatch(/^f: x = /)
      expect(readoutText()).not.toMatch(/Zero/)
    })

    it('with Points off Shift+Right does not move to a special point', async () => {
      await enterOnGraph('f(x) = x^2 - 1')
      await setSwitch('Points', false)
      await settle()
      enter()
      await flushPromises()
      const before = readoutText()

      pressShift('ArrowRight')
      await flushPromises()

      expect(readoutText()).toBe(before)
      expect(readoutText()).not.toMatch(/Zero|Minimum|Maximum/)
    })

    // with f(x) = -(x - 0.3)^2 + 1 the maximum is at (0.3, 1), screen (212, 110)
    const PEAK: Point = [212, 110]

    it('with Points off a point left on a smooth maximum still reads slope 0', async () => {
      await enterOnGraph('f(x) = -(x - 0.3)^2 + 1')
      await settle()
      tap(PEAK)
      await flushPromises()

      await setSwitch('Points', false)

      expect(readoutText()).toBe('f: x = 0.3, y = 1, slope = 0')
    })

    it('with Points off a maximum point moved by an arrow key reads its own slope', async () => {
      await enterOnGraph('f(x) = -(x - 0.3)^2 + 1')
      await settle()
      tap(PEAK)
      await flushPromises()
      await setSwitch('Points', false)

      pressKey(canvas(), { key: 'ArrowLeft' })
      await flushPromises()

      expect(readoutText()).toBe('f: x = 0.2, y = 0.99, slope = 0.2')
    })

    it('with Points off redefining the curve gives the point its own slope, not zero', async () => {
      await enterOnGraph('f(x) = -(x - 0.3)^2 + 1')
      await settle()
      tap(PEAK)
      await flushPromises()
      await setSwitch('Points', false)

      await enterOnGraph('f(x) = -(x - 0.5)^2 + 1')

      expect(readoutText()).toBe('f: x = 0.3, y = 0.96, slope = 0.4')
    })

    it('switching Points back on finds the marks again', async () => {
      await enterOnGraph('f(x) = x^2 - 1')
      await setSwitch('Points', false)
      await setSwitch('Points', true)
      await settle()
      enter()
      await flushPromises()

      pressShift('ArrowRight')
      await flushPromises()

      expect(readoutText()).toMatch(/^Zero of f: x = 1/)
    })

    it('the switches are remembered on a reload', async () => {
      await setSwitch('Tangent', false)

      unmountApp(app)
      app = mountApp({ reload: true })
      await openGraph()

      expect((switchFor('Tangent').element as HTMLInputElement).checked).toBe(false)
      expect((switchFor('Points').element as HTMLInputElement).checked).toBe(true)
    })

    it('the switches form a group labelled Show on graph', () => {
      const group = app.wrapper.get('.show-switches')

      expect(group.attributes('role')).toBe('group')
      expect(group.attributes('aria-label')).toBe('Show on graph')
    })
  })

  describe('Show panel closing', () => {
    const panel = () =>
      app.wrapper.get('.graph > .plot > .zoom > .show').element as HTMLDetailsElement
    const summary = () => app.wrapper.get('.show > summary').element as HTMLElement
    const switchInput = (label: string) =>
      app.wrapper
        .findAll('.show label')
        .find((l) => readText(l.element) === label)!
        .get('input').element as HTMLElement
    const zoomIn = () => app.wrapper.get('button[aria-label="Zoom in"]').element as HTMLElement
    const pressOutside = (target: Element) =>
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))

    async function openPanel() {
      panel().open = true
      await flushPromises()
    }

    it('a press outside the panel closes it', async () => {
      await openGraph()
      await openPanel()

      pressOutside(app.wrapper.get('.curves').element)

      expect(panel().open).toBe(false)
    })

    it('a press inside the panel keeps it open', async () => {
      await openGraph()
      await openPanel()

      pressOutside(switchInput('Tangent'))

      expect(panel().open).toBe(true)
    })

    it('focus moving to a control outside the panel closes it', async () => {
      await openGraph()
      await openPanel()
      switchInput('Points').focus()

      zoomIn().focus()

      expect(panel().open).toBe(false)
    })

    it('focus leaving to no element keeps the panel open', async () => {
      await openGraph()
      await openPanel()
      switchInput('Points').focus()

      switchInput('Points').blur()

      expect(panel().open).toBe(true)
    })

    it('Escape inside the panel closes it and moves focus to Show', async () => {
      await openGraph()
      await openPanel()
      switchInput('Points').focus()

      pressKey(switchInput('Points'), { key: 'Escape' })

      expect(panel().open).toBe(false)
      expect(document.activeElement).toBe(summary())
    })

    it('Escape on the canvas still removes the marked point, and leaves the panel open', async () => {
      await enterOnGraph('f(x) = x^2')
      pointer('pointerdown', 1, 240, 110)
      pointer('pointerup', 1, 240, 110)
      await flushPromises()
      await openPanel()

      pressKey(canvas(), { key: 'Escape' })
      await flushPromises()

      expect(app.wrapper.find('.point-label').exists()).toBe(false)
      expect(panel().open).toBe(true)
    })
  })
})
