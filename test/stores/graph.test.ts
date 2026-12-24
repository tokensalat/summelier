import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { useCalcStore } from '../../src/stores/calc.ts'
import { useGraphStore } from '../../src/stores/graph.ts'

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
