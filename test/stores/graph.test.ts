import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { useCalcStore } from '../../src/stores/calc.ts'
import { useSettingsStore } from '../../src/stores/settings.ts'
import { useGraphStore } from '../../src/stores/graph.ts'
import { plan } from '../../src/graph.ts'

beforeEach(() => {
  const saved = new Map<string, string>()
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => saved.set(k, v),
    },
  })
  setActivePinia(createPinia())
})

test('expressions are plotted and kept out of the calculator history', async () => {
  const g = useGraphStore()
  await g.submit('a*x^2; sin(x)')
  assert.deepEqual(
    g.curves.map((c) => c.src),
    ['a*x^2', 'sin(x)'],
  )
  assert.equal(new Set(g.curves.map((c) => c.color)).size, 2)
  assert.equal(useCalcStore().history.length, 0)
  assert.deepEqual(g.history, ['a*x^2; sin(x)'])
})

test('a solution set is sent to the calculator, not plotted', async () => {
  const g = useGraphStore()
  await g.submit('x in {2, -2}')
  assert.deepEqual(g.curves, [])
  assert.equal(g.error, '')
})

test('defining a function plots it; other definitions only define', async () => {
  const g = useGraphStore()
  await g.submit('f(x) = x^2; k = 3')
  assert.deepEqual(
    g.curves.map((c) => c.src),
    ['f'],
  )
  assert.equal(useCalcStore().vars.k, '3')
})

test('problems are reported, not plotted', async () => {
  const g = useGraphStore()
  await g.submit('x^2 + (')
  assert.equal(g.curves.length, 0)
  assert.ok(g.error)
  await g.submit('y = 1 = 2')
  assert.ok(g.error)
})

test('a plot may use ans, as the calculator does', async () => {
  await useCalcStore().evaluate('2+3')
  const g = useGraphStore()
  await g.submit('ans*x')
  assert.deepEqual(
    g.curves.map((c) => c.src),
    ['ans*x'],
  )
  assert.equal(g.error, '')
})

test('a fresh graph steps its x on Auto', () => {
  assert.equal(useGraphStore().step, 'auto')
})

test('the chosen x step is saved and comes back on a reload', async () => {
  useGraphStore().step = 0.1
  await nextTick()
  setActivePinia(createPinia())
  assert.equal(useGraphStore().step, 0.1)
})

test('a saved x step that is not a choice falls back to Auto', () => {
  localStorage.setItem('summelier:graph', JSON.stringify({ curves: [], history: [], step: 3 }))
  setActivePinia(createPinia())
  assert.equal(useGraphStore().step, 'auto')
})

test('a CAS command is not plotted; the graph says to run it on the Calc tab', async () => {
  const g = useGraphStore()
  await g.submit('diff(x^2)')
  assert.deepEqual(g.curves, [])
  assert.equal(g.error, 'Run diff on the Calc tab')
})

test('a CAS command with an equation is not sent to the calculator from the graph', async () => {
  const g = useGraphStore()
  await g.submit('solve(x^2 = 4)')
  assert.equal(g.error, 'Run solve on the Calc tab')
  assert.equal(useCalcStore().history.length, 0)
})

test('a command result plots its curves on the Graph, without repeating one', () => {
  const calc = useCalcStore()
  const g = useGraphStore()
  g.plotResult(['x ^ 2', '2 * x'])
  g.plotResult(['x ^ 2', '2 * x'])
  assert.deepEqual(
    g.curves.map((c) => c.src),
    ['x ^ 2', '2 * x'],
  )
  assert.equal(calc.history.length, 0)
})

test('a curve that cannot be plotted reports its error, and the others still plot', () => {
  const g = useGraphStore()
  g.plotResult(['x = 2', 'x ^ 2'])
  assert.ok(g.error)
  assert.deepEqual(
    g.curves.map((c) => c.src),
    ['x ^ 2'],
  )
})

test('a plotted curve keeps the values its names had when the result was computed', async () => {
  const calc = useCalcStore()
  await calc.evaluate('a = 2')
  const [entry] = await calc.evaluate('diff(a*x^3)')
  await calc.evaluate('a = 5')
  await calc.evaluate('x = 10')
  const g = useGraphStore()
  g.plotResult(entry.plot ?? [])
  const values = g.curves.map((c) => plan(c.src, calc.scope()).at(2, {}))
  assert.deepEqual(values, [16, 24])
})

test('a constant in a plotted curve keeps its value when the constant is redefined', async () => {
  const calc = useCalcStore()
  const [entry] = await calc.evaluate('limit(pi*t, t, 1)')
  await calc.evaluate('pi = 3')
  const g = useGraphStore()
  g.plotResult(entry.plot ?? [])
  assert.equal(plan(g.curves[0].src, calc.scope()).at(1, {}), Math.PI)
})

test('a plotted x keeps its meaning when a function named x is defined later', async () => {
  const calc = useCalcStore()
  const [entry] = await calc.evaluate('solve(t = 2, t)')
  await calc.evaluate('x(s) = s^2')
  const g = useGraphStore()
  g.plotResult(entry.plot ?? [])
  assert.equal(plan(g.curves[0].src, calc.scope()).at(3, {}), 3)
})

test('a curve written with other spacing than a plotted one is not plotted again', () => {
  const g = useGraphStore()
  g.plotResult(['x^2'])
  g.plotResult(['x ^ 2'])
  assert.deepEqual(
    g.curves.map((c) => c.src),
    ['x ^ 2'],
  )
})

const SHADE = { from: '0', to: '1' }

test('a definite integral shades its curve, and replotting it with other bounds updates the shade', () => {
  const g = useGraphStore()
  g.plotResult(['x ^ 2'], { area: SHADE })
  g.plotResult(['x ^ 2'], { area: { from: '0', to: '2' } })
  assert.equal(g.curves.length, 1)
  assert.deepEqual(g.curves[0].area, { from: '0', to: '2' })
})

test('replotting a curve without a shade keeps the shade it has', () => {
  const g = useGraphStore()
  g.plotResult(['x ^ 2'], { area: SHADE })
  g.plotResult(['x^2'])
  assert.deepEqual(g.curves[0].area, SHADE)
})

test('a shade belongs to its own curve only', () => {
  const g = useGraphStore()
  g.plotResult(['x ^ 2'], { area: SHADE })
  g.plotResult(['2 * x'])
  assert.equal(g.curves[1].area, undefined)
})

test('a shade is saved with its curve and comes back on reload, infinite ends included', async () => {
  const shade = { from: '-Infinity', to: '1' }
  useGraphStore().plotResult(['exp(-x^2)'], { area: shade })
  await nextTick()
  setActivePinia(createPinia())
  assert.deepEqual(useGraphStore().curves[0].area, shade)
})

test('a saved shade that is malformed is dropped, and its curve is kept', () => {
  globalThis.localStorage.setItem(
    'summelier:graph',
    JSON.stringify({ curves: [{ src: 'x ^ 2', color: '#3b6fd4', area: { from: 'a', to: '1' } }] }),
  )
  setActivePinia(createPinia())
  assert.deepEqual(useGraphStore().curves, [{ src: 'x ^ 2', color: '#3b6fd4' }])
})

test('removing a shaded curve removes its shade with it', () => {
  const g = useGraphStore()
  g.plotResult(['x ^ 2'], { area: SHADE })
  g.remove(0)
  assert.deepEqual(g.curves, [])
})

test('a solve asks the graph to bring its roots into view, each on the curve', () => {
  const g = useGraphStore()
  g.plotResult(['x ^ 2', '4'], { roots: [-2, 2] })
  assert.deepEqual(g.reveal, [
    [-2, 4],
    [2, 4],
  ])
  g.clearReveal()
  assert.equal(g.reveal, undefined)
})

test('a root where the curve is not drawn is not asked to be seen', () => {
  const g = useGraphStore()
  g.plotResult(['1 / x'], { roots: [0] })
  assert.equal(g.reveal, undefined)
})

test('a plot without roots asks for no view', () => {
  const g = useGraphStore()
  g.plotResult(['x ^ 2'], { area: SHADE })
  assert.equal(g.reveal, undefined)
})

test('all three details show on a fresh graph', () => {
  assert.deepEqual(useGraphStore().details, { points: true, tangent: true, areas: true })
})

test('a detail switched off is saved and stays off on a reload', async () => {
  useGraphStore().details.tangent = false
  await nextTick()
  setActivePinia(createPinia())
  assert.deepEqual(useGraphStore().details, { points: true, tangent: false, areas: true })
})

test('a save from before the switches shows every detail', () => {
  localStorage.setItem('summelier:graph', JSON.stringify({ curves: [], history: [], step: 0.1 }))
  setActivePinia(createPinia())
  assert.deepEqual(useGraphStore().details, { points: true, tangent: true, areas: true })
})

test('a percent typed as a plot is read as a percent, and a bad one is reported', async () => {
  const g = useGraphStore()
  await g.submit('20% of x; 20% of')
  assert.deepEqual(
    g.curves.map((c) => c.src),
    ['20/100 * x'],
  )
  assert.match(g.error, /number after of/)
})

test('a typed curve is drawn in the angle setting and redraws when it changes', async () => {
  const settings = useSettingsStore()
  const g = useGraphStore()
  await g.submit('sin(x)')
  assert.equal(g.sourceOf(g.curves[0]), 'sin(x)')
  settings.angle = 'deg'
  assert.equal(g.sourceOf(g.curves[0]), 'sin_deg(x)')
  assert.equal(g.curves[0].src, 'sin(x)')
})

test('a result plotted from the calculator is in radians whatever the setting', () => {
  const settings = useSettingsStore()
  const g = useGraphStore()
  settings.angle = 'deg'
  g.plotResult(['sin(x)'])
  settings.angle = 'rad'
  assert.equal(g.sourceOf(g.curves[0]), 'sin(x)')
  settings.angle = 'deg'
  assert.equal(g.sourceOf(g.curves[0]), 'sin(x)')
  assert.equal(g.curves[0].fixed, true)
})

test('a fixed result is kept fixed when the graph is saved and restored', async () => {
  const settings = useSettingsStore()
  settings.angle = 'deg'
  useGraphStore().plotResult(['sin(x)'])
  await nextTick()
  setActivePinia(createPinia()) // a fresh page load
  const restored = useGraphStore()
  assert.equal(restored.curves[0].fixed, true)
  assert.equal(restored.sourceOf(restored.curves[0]), 'sin(x)')
})

test('a result matches a typed curve by its effective source, so it is not plotted twice', async () => {
  const settings = useSettingsStore()
  const g = useGraphStore()
  settings.angle = 'deg'
  await g.submit('sin(x)')
  g.plotResult(['sin_deg(x)'])
  assert.equal(g.curves.length, 1)
})

test('a result does not match a typed curve that reads differently in the setting', async () => {
  const g = useGraphStore()
  await g.submit('sin(x)') // radians while the setting is radians
  useSettingsStore().angle = 'deg'
  g.plotResult(['sin(x)'])
  assert.equal(g.curves.length, 2)
})

test('the roots of a result are revealed on its own radian curve in degree mode', () => {
  const settings = useSettingsStore()
  const g = useGraphStore()
  settings.angle = 'deg'
  g.plotResult(['sin(x)'], { roots: [1] })
  assert.ok(g.reveal)
  assert.ok(Math.abs((g.reveal?.[0]?.[1] ?? NaN) - Math.sin(1)) < 1e-12)
})

test('a result that matches a typed curve takes over its text and is fixed', async () => {
  const g = useGraphStore()
  await g.submit('x^2')
  g.plotResult(['x ^ 2'])
  assert.equal(g.curves.length, 1)
  assert.equal(g.curves[0].src, 'x ^ 2')
  assert.equal(g.curves[0].fixed, true)
})

test('a graph error in degree mode is worded and placed as in radian mode', async () => {
  const g = useGraphStore()
  await g.submit('sin(')
  const radian = g.error
  useSettingsStore().angle = 'deg'
  await g.submit('sin(')
  assert.ok(radian)
  assert.equal(g.error, radian)
})

test('a plot may call ans as a product, as the calculator does', async () => {
  await useCalcStore().evaluate('2+3')
  const g = useGraphStore()
  await g.submit('ans(x+1)')
  assert.equal(g.error, '')
  assert.deepEqual(
    g.curves.map((c) => c.src),
    ['ans*(x+1)'],
  )
})
