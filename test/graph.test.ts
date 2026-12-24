import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  nearestCurve,
  niceStep,
  plan,
  slopeAt,
  trace,
  traceReadout,
  type Sampler,
} from '../src/graph.ts'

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

/** Reach of one world unit and a tall enough view, for the nearest-curve tests. */
const NEAR = { reach: 1, span: 100 }

/** The y of an expression with no sliders, as a sampler over x. */
function sampler(src: string): Sampler {
  const curve = plan(src, {})
  return (x) => curve.at(x, {})
}

test('slope of a line is its gradient, and of a curve is its tangent', () => {
  const line = sampler('2x+1')
  assert.ok(Math.abs(slopeAt(line, 3)! - 2) < 1e-6)
  const parabola = sampler('x^2')
  assert.ok(Math.abs(slopeAt(parabola, 3)! - 6) < 1e-6)
})

test('slope is undefined at a square-root edge, where one side is not drawn', () => {
  const root = sampler('sqrt(x)')
  assert.equal(slopeAt(root, 0), undefined)
  assert.ok(Math.abs(slopeAt(root, 4)! - 0.25) < 1e-6)
})

test('slope is undefined at the corner of abs, where the two sides disagree', () => {
  const corner = sampler('abs(x)')
  assert.equal(slopeAt(corner, 0), undefined)
  assert.ok(Math.abs(slopeAt(corner, 2)! - 1) < 1e-6)
})

test('slope is undefined where 1/x is undefined, and -1/4 at x = 2', () => {
  const inv = sampler('1/x')
  assert.equal(slopeAt(inv, 0), undefined)
  assert.ok(Math.abs(slopeAt(inv, 2)! + 0.25) < 1e-6)
})

test('the nearest curve within reach is the one with the closest point', () => {
  const samplers = [sampler('x+3'), sampler('x')]
  assert.equal(nearestCurve([0, 0.4], samplers, NEAR)?.index, 1)
  assert.equal(nearestCurve([0, 2.4], samplers, NEAR)?.index, 0)
})

test('no curve is nearest when every curve is out of reach or undrawn', () => {
  assert.equal(nearestCurve([0, 5], [sampler('x')], NEAR), undefined)
  assert.equal(nearestCurve([0, 0], [undefined], NEAR), undefined)
  assert.equal(nearestCurve([0, 0], [], NEAR), undefined)
})

test('a curve that is undefined near the point is skipped for the next one', () => {
  assert.equal(nearestCurve([0, 0], [sampler('1/x'), sampler('x')], NEAR)?.index, 1)
})

test('a reading is name, x, y and slope, rounded to the precision the zoom shows', () => {
  const reading = { name: 'f', x: 1.23456, y: 2, slope: 3.14159 }
  assert.equal(traceReadout(reading, 0.025), 'f: x = 1.235, y = 2, slope = 3.142')
  assert.equal(traceReadout(reading, 0.001), 'f: x = 1.2346, y = 2, slope = 3.1416')
})

test('the slope is left out of a reading when it is undefined, and y shows undefined', () => {
  assert.equal(
    traceReadout({ name: 'g', x: 0, y: undefined, slope: undefined }, 1),
    'g: x = 0, y = undefined',
  )
  assert.equal(traceReadout({ name: 'g', x: 0, y: 1, slope: undefined }, 1), 'g: x = 0, y = 1')
})

test('a reading rounds to whole numbers when zoomed far out, but keeps a small value to three digits', () => {
  assert.equal(
    traceReadout({ name: 'h', x: 1234.5, y: 0.4, slope: 0 }, 100),
    'h: x = 1235, y = 0.4, slope = 0',
  )
})

test('the marker goes to the x where the curve is closest to the tap, not the tapped x', () => {
  const hit = nearestCurve([1, 1.2], [sampler('x')], NEAR)
  assert.ok(hit && Math.abs(hit.x - 1.1) < 0.05)
})

test('near an asymptote the nearest point is on the steep branch, not at the tapped x', () => {
  const hit = nearestCurve([1.5, 10], [sampler('tan(x)')], NEAR)
  assert.ok(hit && Math.abs(hit.x - Math.atan(10)) < 0.05)
})

test('the turning point of a parabola has slope zero, not undefined', () => {
  assert.ok(Math.abs(slopeAt(sampler('x^2'), 0)!) < 1e-6)
})

test('an abs corner with a tiny slope is still a corner, not a flat line', () => {
  assert.equal(slopeAt(sampler('abs(x)/3000'), 0), undefined)
})

test('a tiny slope or value keeps significant digits when the zoom shows it', () => {
  const reading = { name: 'k', x: 1, y: 1 / 3000, slope: 1 / 3000 }
  assert.equal(traceReadout(reading, 100), 'k: x = 1, y = 0, slope = 0')
  assert.equal(traceReadout(reading, 0.025), 'k: x = 1, y = 0.000333, slope = 0.000333')
  const small = { name: 'm', x: 1, y: 0.0004, slope: 0.0004 }
  assert.equal(traceReadout(small, 0.025), 'm: x = 1, y = 0.0004, slope = 0.0004')
})

test('a steep curve is hit by a tap beside it, measured to its segments', () => {
  const hit = nearestCurve([0.2, 0], [sampler('100*x')], { reach: 1, span: 50 })
  assert.equal(hit?.index, 0)
  assert.ok(Math.abs(hit.x) < 0.03)
})

test('a segment across a pole is not a curve, so a tap at the pole finds nothing', () => {
  assert.equal(nearestCurve([0, 0], [sampler('1/x')], { reach: 1, span: 10 }), undefined)
})

test('the turning point of a parabola with a steep slope is smooth, with slope zero', () => {
  assert.ok(Math.abs(slopeAt(sampler('10*x^2'), 0)!) < 1e-6)
  assert.ok(Math.abs(slopeAt(sampler('cos(4*x)'), 0)!) < 1e-6)
})

test('noise far below the view scale reads as zero, and x keeps the zoom decimals only', () => {
  const noise = { name: 'f', x: 2.78e-17, y: -1.89e-15, slope: -1.89e-15 }
  assert.equal(traceReadout(noise, 0.025), 'f: x = 0, y = 0, slope = 0')
})

test('a tiny value far outside the zoom does not throw', () => {
  const tiny = { name: 'f', x: 1e-300, y: 1e-250, slope: 1e-250 }
  assert.doesNotThrow(() => traceReadout(tiny, 1e-300))
})
