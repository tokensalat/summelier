import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plan } from '../../src/graph.ts'
import { useGraphStore } from '../../src/stores/graph.ts'
import { freshApp } from './harness.ts'

test('submitted expressions become curves in the order typed', async () => {
  const { calc } = freshApp()
  const graph = useGraphStore()
  await graph.submit('a*x^2; sin(x)')
  assert.deepEqual(
    graph.curves.map((c) => c.src),
    ['a*x^2', 'sin(x)'],
  )
  assert.equal(graph.error, '')
  assert.equal(calc.history.length, 0)
})

test('a defined function is plotted by its name, and plan can evaluate it', async () => {
  const { calc } = freshApp()
  const graph = useGraphStore()
  await graph.submit('f(x) = x^2 + 1')
  assert.deepEqual(
    graph.curves.map((c) => c.src),
    ['f'],
  )
  const curve = plan('f', calc.vars)
  assert.equal(curve.at(3, {}), 10)
})

test('an unfinished expression is not offered as a curve; the reason is shown', async () => {
  freshApp()
  const graph = useGraphStore()
  await graph.submit('x^2 + (')
  assert.deepEqual(graph.curves, [])
  assert.notEqual(graph.error, '')
  assert.throws(() => plan('x^2 + (', {}))
})

test('malformed input with two = signs is rejected, not plotted', async () => {
  const { calc } = freshApp()
  const graph = useGraphStore()
  await graph.submit('y = 1 = 2')
  assert.deepEqual(graph.curves, [])
  assert.notEqual(graph.error, '')
  assert.deepEqual(calc.vars, {})
})

test('a valid equation that is not a definition goes to the calculator, not the graph', async () => {
  const { calc } = freshApp()
  const graph = useGraphStore()
  await graph.submit('x + 2 = 4')
  assert.deepEqual(graph.curves, [])
  assert.equal(graph.error, '')
  assert.equal(calc.history.length, 1)
  assert.equal(calc.history[0].error, undefined)
  assert.equal(calc.history[0].symbolic, 'x = 2')
  assert.deepEqual(calc.vars, {})
})

test('a valid input after an invalid one clears the error and plots only the valid curve', async () => {
  freshApp()
  const graph = useGraphStore()
  await graph.submit('x^2 + (')
  await graph.submit('sin(x)')
  assert.equal(graph.error, '')
  assert.deepEqual(
    graph.curves.map((c) => c.src),
    ['sin(x)'],
  )
})

test('free names other than x become sliders', async () => {
  const { calc } = freshApp()
  const graph = useGraphStore()
  await graph.submit('a*x^2 + k')
  const [curve] = graph.curves
  const { x, free } = plan(curve.src, calc.vars)
  assert.equal(x, 'x')
  assert.deepEqual(free, ['a', 'k'])
})

test('a single-letter unit name such as b (bit) is offered as a slider', async () => {
  const { calc } = freshApp()
  const graph = useGraphStore()
  await graph.submit('a*x^2 + b')
  const [curve] = graph.curves
  assert.deepEqual(plan(curve.src, calc.vars).free, ['a', 'b'])
})

test('a name already defined in the calculator is not a slider', async () => {
  const { calc } = freshApp()
  const graph = useGraphStore()
  await graph.submit('a = 2')
  await graph.submit('a*x^2 + k')
  const [curve] = graph.curves
  assert.deepEqual(plan(curve.src, calc.vars).free, ['k'])
})

test('each curve gets a different colour until the palette wraps, then the seventh reuses the first', async () => {
  freshApp()
  const graph = useGraphStore()
  await graph.submit('x; 2*x; 3*x; 4*x; 5*x; 6*x; 7*x')
  const colours = graph.curves.map((c) => c.color)
  assert.equal(colours.length, 7)
  assert.equal(new Set(colours.slice(0, 6)).size, 6)
  assert.equal(colours[6], colours[0])
})

test('plotted curves and their input history survive a reload', async () => {
  const { reload } = freshApp()
  const graph = useGraphStore()
  await graph.submit('sin(x)')
  await graph.submit('cos(x)')
  await reload()
  const restored = useGraphStore()
  assert.deepEqual(
    restored.curves.map((c) => c.src),
    ['sin(x)', 'cos(x)'],
  )
  assert.deepEqual(restored.history, ['sin(x)', 'cos(x)'])
})

test('removing a curve is saved across a reload', async () => {
  const { reload } = freshApp()
  const graph = useGraphStore()
  await graph.submit('sin(x); cos(x)')
  graph.remove(0)
  await reload()
  assert.deepEqual(
    useGraphStore().curves.map((c) => c.src),
    ['cos(x)'],
  )
})

test('only the last 200 inputs are saved; the session keeps them all', async () => {
  const { reload } = freshApp()
  const graph = useGraphStore()
  for (let i = 1; i <= 201; i++) await graph.submit(`x+${i}`)
  assert.equal(graph.history.length, 201)
  await reload()
  const restored = useGraphStore()
  assert.equal(restored.history.length, 200)
  assert.equal(restored.history[0], 'x+2')
  assert.equal(restored.history.at(-1), 'x+201')
})

test('a function defined before a reload still plots after it', async () => {
  const { reload } = freshApp()
  const graph = useGraphStore()
  await graph.submit('f(x) = 2*x')
  const { calc } = await reload()
  const restored = useGraphStore()
  assert.deepEqual(
    restored.curves.map((c) => c.src),
    ['f'],
  )
  assert.equal(plan('f', calc.vars).at(4, {}), 8)
})
