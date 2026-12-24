import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { useCalcStore } from '../../src/stores/calc.ts'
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

test('expressions are plotted and kept out of the calculator history', () => {
  const g = useGraphStore()
  g.submit('a*x^2; sin(x)')
  assert.deepEqual(
    g.curves.map((c) => c.src),
    ['a*x^2', 'sin(x)'],
  )
  assert.equal(new Set(g.curves.map((c) => c.color)).size, 2)
  assert.equal(useCalcStore().history.length, 0)
  assert.deepEqual(g.history, ['a*x^2; sin(x)'])
})

test('defining a function plots it; other definitions only define', () => {
  const g = useGraphStore()
  g.submit('f(x) = x^2; k = 3')
  assert.deepEqual(
    g.curves.map((c) => c.src),
    ['f'],
  )
  assert.equal(useCalcStore().vars.k, '3')
})

test('problems are reported, not plotted', () => {
  const g = useGraphStore()
  g.submit('x^2 + (')
  assert.equal(g.curves.length, 0)
  assert.ok(g.error)
  g.submit('y = 1 = 2')
  assert.ok(g.error)
})

test('a plot may use ans, as the calculator does', () => {
  useCalcStore().evaluate('2+3')
  const g = useGraphStore()
  g.submit('ans*x')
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

test('a CAS command is not plotted; the graph says to run it on the Calc tab', () => {
  const g = useGraphStore()
  g.submit('diff(x^2)')
  assert.deepEqual(g.curves, [])
  assert.equal(g.error, 'Run diff on the Calc tab')
})

test('a CAS command with an equation is not sent to the calculator from the graph', () => {
  const g = useGraphStore()
  g.submit('solve(x^2 = 4)')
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

test('a plotted curve keeps the values its names had when the result was computed', () => {
  const calc = useCalcStore()
  calc.evaluate('a = 2')
  const [entry] = calc.evaluate('diff(a*x^3)')
  calc.evaluate('a = 5')
  calc.evaluate('x = 10')
  const g = useGraphStore()
  g.plotResult(entry.plot ?? [])
  const values = g.curves.map((c) => plan(c.src, calc.scope()).at(2, {}))
  assert.deepEqual(values, [16, 24])
})

test('a constant in a plotted curve keeps its value when the constant is redefined', () => {
  const calc = useCalcStore()
  const [entry] = calc.evaluate('limit(pi*t, t, 1)')
  calc.evaluate('pi = 3')
  const g = useGraphStore()
  g.plotResult(entry.plot ?? [])
  assert.equal(plan(g.curves[0].src, calc.scope()).at(1, {}), Math.PI)
})

test('a plotted x keeps its meaning when a function named x is defined later', () => {
  const calc = useCalcStore()
  const [entry] = calc.evaluate('solve(t = 2, t)')
  calc.evaluate('x(s) = s^2')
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
    ['x^2'],
  )
})
