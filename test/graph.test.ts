import assert from 'node:assert/strict'
import { test } from 'node:test'
import { niceStep, plan, trace } from '../src/graph.ts'

test('free names other than x become sliders', () => {
  const c = plan('a*x^2 + w', {})
  assert.deepEqual(c.free, ['a', 'w'])
  assert.equal(c.at(2, { a: 3, w: 1 }), 13)
})

test('defined functions plot by name or by call; defined names are substituted', () => {
  const vars = { f: 'f(x) = x ^ 2', k: '3', x: '2 + 4' }
  assert.equal(plan('f', vars).at(3, {}), 9)
  assert.equal(plan('f(x) + k', vars).at(3, {}), 12)
  assert.equal(plan('x', vars).at(5, {}), 5) // a stored x does not freeze the plot
})

test('a lone other name is the variable; equations are refused', () => {
  const c = plan('sin(q)', {})
  assert.equal(c.x, 'q')
  assert.deepEqual(c.free, [])
  assert.throws(() => plan('y = x', {}))
})

test('undefined stretches and asymptotes break the line', () => {
  const root = plan('sqrt(x)', {})
  const [one] = trace((x) => root.at(x, {}), -4, 4, 80, 20)
  assert.ok(one[0][0] >= 0) // nothing drawn for x < 0
  const inv = plan('1/x', {})
  assert.equal(trace((x) => inv.at(x, {}), -1, 1.01, 200, 10).length, 2)
})

test('niceStep', () => {
  assert.equal(niceStep(0.7), 1)
  assert.equal(niceStep(1.1), 2)
  assert.equal(niceStep(30), 50)
})

test('a single-letter unit name is a parameter in a plot', () => {
  const c = plan('x+b', {})
  assert.deepEqual(c.free, ['b'])
  assert.equal(c.at(2, { b: 3 }), 5)
})

test('single-letter unit parameters sit beside x', () => {
  const c = plan('m*x+b', {})
  assert.deepEqual(c.free, ['m', 'b'])
  assert.equal(c.at(2, { m: 2, b: 1 }), 5)
})

test('a single-letter unit with no x is the independent variable', () => {
  const c = plan('t^2', {})
  assert.equal(c.x, 't')
  assert.deepEqual(c.free, [])
  assert.equal(c.at(3, {}), 9)
})

test('a stored value for a unit-named variable is used, not a slider', () => {
  const c = plan('x+b', { b: '3' })
  assert.deepEqual(c.free, [])
  assert.equal(c.at(2, {}), 5)
})

test('e, i and pi stay constants, and multi-letter units still plot', () => {
  assert.deepEqual(plan('e*x', {}).free, [])
  assert.deepEqual(plan('pi*x', {}).free, [])
  assert.deepEqual(plan('i*x', {}).free, [])
  const degrees = plan('sin(x deg)', {})
  assert.deepEqual(degrees.free, [])
  assert.ok(Math.abs(degrees.at(90, {}) - 1) < 1e-12)
})
