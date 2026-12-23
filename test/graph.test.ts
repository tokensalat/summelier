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

test('a plot with a unit in it evaluates the unit as math.js does', () => {
  assert.deepEqual(plan('x m/cm', {}).free, [])
  assert.equal(plan('x m/cm', {}).at(2, {}), 200)
  assert.equal(plan('x h/s', {}).at(2, {}), 7200)
})

test('a stored value with units does not make a slider, and keeps its units', () => {
  const c = plan('x*d/cm', { d: '5 m' })
  assert.deepEqual(c.free, [])
  assert.equal(c.at(2, {}), 1000)
  assert.deepEqual(plan('x+b', { b: '3 b' }).free, [])
})

test('a stored function with units keeps them when plotted by name', () => {
  const c = plan('f', { f: 'f(x) = x*(1 m)/(1 cm)' })
  assert.deepEqual(c.free, [])
  assert.equal(c.at(2, {}), 200)
})

test('a conversion that draws nothing gives sliders for its unit letters', () => {
  assert.deepEqual(plan('(x+b) to m', {}).free, ['b', 'm'])
  assert.deepEqual(plan('number(x+b, m)', {}).free, ['b', 'm'])
})

test('a slider of another curve does not replace a unit of the same name', () => {
  assert.equal(plan('x m/cm', {}).at(2, { m: 7 }), 200)
})

test('the first name in the input is the variable when there is no x', () => {
  const c = plan('t^2+a', {})
  assert.equal(c.x, 't')
  assert.deepEqual(c.free, ['a'])
  assert.equal(c.at(3, { a: 1 }), 10)
})

test('a number times a one-letter name is a parameter, not a unit', () => {
  assert.deepEqual(plan('x+2b', {}).free, ['b'])
  assert.equal(plan('x+2b', {}).at(1, { b: 3 }), 7)
  assert.equal(plan('3t+a', {}).x, 't')
  assert.deepEqual(plan('3t+a', {}).free, ['a'])
  assert.equal(plan('3t+a', {}).at(2, { a: 1 }), 7)
  assert.deepEqual(plan('5 N*x/(1 N)', {}).free, [])
  assert.equal(plan('5 N*x/(1 N)', {}).at(2, {}), 10)
})

test('a unit letter multiplied in by juxtaposition with no value is a slider', () => {
  const c = plan('m x+b', {})
  assert.deepEqual(c.free, ['m', 'b'])
  assert.equal(c.at(2, { m: 2, b: 1 }), 5)
})

test('a unit letter times sin(x) is a slider', () => {
  const c = plan('A sin(x)', {})
  assert.deepEqual(c.free, ['A'])
  assert.ok(Math.abs(c.at(Math.PI / 2, { A: 3 }) - 3) < 1e-12)
})

test('a unit letter inside sin(2 pi t) is the variable', () => {
  const c = plan('sin(2 pi t)', {})
  assert.equal(c.x, 't')
  assert.deepEqual(c.free, [])
  assert.ok(Math.abs(c.at(0.25, {}) - 1) < 1e-12)
})

test('a leading minus on a number times a unit letter gives a slider', () => {
  const c = plan('-2b+x', {})
  assert.deepEqual(c.free, ['b'])
  assert.equal(c.at(1, { b: 3 }), -5)
})

test('a power of a unit letter with a coefficient gives sliders for both letters', () => {
  const c = plan('1/2 g t^2', {})
  assert.deepEqual([c.x, ...c.free].sort(), ['g', 't'])
})

test('a stored function whose body has unit letters is plotted with sliders', () => {
  const c = plan('f', { f: 'f(x) = m x+b' })
  assert.deepEqual(c.free, ['m', 'b'])
  assert.equal(c.at(2, { m: 2, b: 1 }), 5)
})

test('a stored unit value gives no slider and keeps its units', () => {
  const c = plan('x*d/s', { d: '5 h' })
  assert.deepEqual(c.free, [])
  assert.equal(c.at(2, {}), 36000)
})

test('a product of hours over seconds is 7200 at x = 2', () => {
  const c = plan('x*(1 h)/(1 s)', {})
  assert.deepEqual(c.free, [])
  assert.equal(c.at(2, {}), 7200)
})

test('x*1 m/m has no slider', () => {
  const c = plan('x*1 m/m', {})
  assert.deepEqual(c.free, [])
  assert.equal(c.at(2, {}), 2)
})

test('a bare stored function plots against its first parameter', () => {
  const c = plan('f', { f: 'f(t) = g*t^2/2' })
  assert.equal(c.x, 't')
  assert.deepEqual(c.free, ['g'])
  assert.equal(c.at(2, { g: 2 }), 4)
})

test('a bare stored function with a unit letter in it plots against its parameter', () => {
  const c = plan('f', { f: 'f(t) = a*t^2' })
  assert.equal(c.x, 't')
  assert.deepEqual(c.free, ['a'])
  assert.equal(c.at(3, { a: 1 }), 9)
})

test('a curve that draws only near zero keeps its unit and has no slider', () => {
  const c = plan('sqrt(1-(x m/cm)^2)', {})
  assert.deepEqual(c.free, [])
  assert.ok(Math.abs(c.at(0.001, {}) - Math.sqrt(0.99)) < 1e-12)
})

test('a curve real only on a narrow band keeps its unit and has no slider', () => {
  const c = plan('sqrt(1-((x-3) m/cm)^2)', {})
  assert.deepEqual(c.free, [])
  assert.equal(c.at(3, {}), 1)
})

test('a stored function of t plots by its name', () => {
  const c = plan('f', { f: 'f(t) = 2 * t + 1' })
  assert.equal(c.at(2, {}), 5)
})

test('a stored function of t plots with its parameter as the variable', () => {
  const c = plan('f', { f: 'f(t) = t ^ 2 + 1' })
  assert.equal(c.x, 't')
  assert.equal(c.at(3, {}), 10)
})
