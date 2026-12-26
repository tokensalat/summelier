import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  canonicalCurve,
  curveLabel,
  distinctCurves,
  drawable,
  effectiveSource,
  gridLines,
  gridPointOn,
  gridStep,
  isStepChoice,
  nearestCurve,
  niceStep,
  parseCoordinate,
  placeLabel,
  plan,
  revealedCentre,
  shadedPolygons,
  slopeAt,
  snapToStep,
  stepBeyond,
  tangentDashOffset,
  tangentEnds,
  trace,
  traceFields,
  traceReadout,
  type Point,
  type Rect,
  type Sampler,
  viewIncluding,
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

test('a function used as a value is refused as a curve, a bare name is still plotted', () => {
  const vars = { f: 'f(x) = x ^ 2' }
  assert.throws(() => plan('f + 1', vars), /f is a function, not a value/)
  assert.throws(() => plan('a/f', vars), /f is a function, not a value/)
  assert.equal(plan('f', vars).at(3, {}), 9)
})

test('a function reached through a stored name is refused as a curve', () => {
  const vars = { f: 'f(x) = x ^ 2', k: 'f + 1' }
  assert.throws(() => plan('k*x', vars), /f is a function, not a value/)
})

test('a parameter named like a function is not a value when its function is plotted', () => {
  assert.equal(plan('h', { h: 'h(g) = g ^ 2', g: 'g(x) = x' }).at(3, {}), 9)
  assert.doesNotThrow(() => plan('h', { h: 'h(h) = h ^ 2' }))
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

test('hyperbolic, reciprocal and root curves plot their values', () => {
  assert.equal(plan('sinh(x)', {}).at(0.5, {}), Math.sinh(0.5))
  assert.equal(plan('sec(x)', {}).at(0.5, {}), 1 / Math.cos(0.5))
  assert.ok(Math.abs(plan('cbrt(x)', {}).at(-8, {}) + 2) < 1e-12)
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
  assert.deepEqual(plan('x @m/cm', {}).free, [])
  assert.equal(plan('x @m/cm', {}).at(2, {}), 200)
  assert.equal(plan('x @h/@s', {}).at(2, {}), 7200)
})

test('a stored value with units does not make a slider, and keeps its units', () => {
  const c = plan('x*d/cm', { d: '5 @m' })
  assert.deepEqual(c.free, [])
  assert.equal(c.at(2, {}), 1000)
  assert.deepEqual(plan('x+b', { b: '3 @b' }).free, [])
})

test('a stored function with units keeps them when plotted by name', () => {
  const c = plan('f', { f: 'f(x) = x*(1 @m)/(1 cm)' })
  assert.deepEqual(c.free, [])
  assert.equal(c.at(2, {}), 200)
})

test('a conversion that draws nothing gives sliders for its unit letters', () => {
  assert.deepEqual(plan('(x+b) to @m', {}).free, ['b'])
  assert.deepEqual(plan('number(x+b, @m)', {}).free, ['b'])
})

test('a slider of another curve does not replace a unit of the same name', () => {
  assert.equal(plan('x @m/cm', {}).at(2, { m: 7 }), 200)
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
  assert.deepEqual(plan('5 @N*x/(1 @N)', {}).free, [])
  assert.equal(plan('5 @N*x/(1 @N)', {}).at(2, {}), 10)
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
  const c = plan('x*d/@s', { d: '5 @h' })
  assert.deepEqual(c.free, [])
  assert.equal(c.at(2, {}), 36000)
})

test('a product of hours over seconds is 7200 at x = 2', () => {
  const c = plan('x*(1 @h)/(1 @s)', {})
  assert.deepEqual(c.free, [])
  assert.equal(c.at(2, {}), 7200)
})

test('x*1 m/m has no slider', () => {
  const c = plan('x*1 @m/@m', {})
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
  const c = plan('sqrt(1-(x @m/cm)^2)', {})
  assert.deepEqual(c.free, [])
  assert.ok(Math.abs(c.at(0.001, {}) - Math.sqrt(0.99)) < 1e-12)
})

test('a curve real only on a narrow band keeps its unit and has no slider', () => {
  const c = plan('sqrt(1-((x-3) @m/cm)^2)', {})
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

test('slope is undefined at the step of floor, and zero between the steps', () => {
  const steps = sampler('floor(x)')
  assert.equal(slopeAt(steps, 1), undefined)
  assert.equal(slopeAt(steps, 1.5), 0)
})

test('slope of a smooth curve with a large offset is defined and exact at every x tried', () => {
  const cases: [string, (x: number) => number][] = [
    ['x/3+1000', () => 1 / 3],
    ['0.1x+20', () => 0.1],
    ['sin(x)+100', (x) => Math.cos(x)],
  ]
  for (const [src, slopeOf] of cases) {
    const at = sampler(src)
    for (let i = -134; i <= 134; i++) {
      const x = i * 0.37
      const slope = slopeAt(at, x)
      assert.ok(slope !== undefined, `${src} has no slope at ${x}`)
      assert.ok(Math.abs(slope - slopeOf(x)) < 1e-6, `${src} at ${x} has slope ${slope}`)
    }
  }
})

test('slope is undefined at a vertical jump whose two sides agree, as sign and cbrt have at 0', () => {
  assert.equal(slopeAt(sampler('sign(x)'), 0), undefined)
  assert.equal(slopeAt(sampler('cbrt(x)'), 0), undefined)
})

test('slope is undefined just past the pole of 1/x, where the steps disagree in sign', () => {
  assert.equal(slopeAt(sampler('1/x'), 1e-6), undefined)
})

test('the corner of abs and the step of floor stay undefined far from zero, under a large offset', () => {
  assert.equal(slopeAt(sampler('abs(x)+1000'), 0), undefined)
  assert.equal(slopeAt(sampler('floor(x)+1000'), 1), undefined)
})

test('slope of x*abs(x) at its turning point is zero, not undefined', () => {
  assert.ok(Math.abs(slopeAt(sampler('x*abs(x)'), 0)!) < 1e-5)
})

const BOX = { width: 100, height: 80 }

test('a tangent of slope zero is a horizontal line through its point', () => {
  const [a, b] = tangentEnds([50, 40], 0, BOX)!
  assert.equal(a[1], 40)
  assert.equal(b[1], 40)
  assert.ok(a[0] < b[0])
})

test('a tangent of slope 1 rises to the right on screen, so it runs up and right', () => {
  const [a, b] = tangentEnds([50, 40], 1, BOX)!
  assert.ok(Math.abs(a[0] - 50 + (a[1] - 40)) < 1e-9)
  assert.ok(Math.abs(b[0] - 50 + (b[1] - 40)) < 1e-9)
  assert.ok(b[0] > a[0] && b[1] < a[1])
})

test('a tangent of slope -1 falls to the right on screen', () => {
  const [a, b] = tangentEnds([50, 40], -1, BOX)!
  assert.ok(Math.abs(a[1] - 40 - (a[0] - 50)) < 1e-9)
  assert.ok(b[0] > a[0] && b[1] > a[1])
})

test('a tangent from an anchor far off the plot is clipped to the plot', () => {
  // y = 70 + 1e-5 x, so the line enters the plot at x = 0 and leaves it at x = 100
  const [a, b] = tangentEnds([-5e6, 20], -1e-5, BOX)!
  assert.ok(Math.abs(a[0]) < 1e-6 && Math.abs(b[0] - 100) < 1e-6)
  assert.ok(Math.abs(a[1] - 70) < 1e-6 && Math.abs(b[1] - 70.001) < 1e-6)
})

test('a tangent whose line misses the plot has no ends to draw', () => {
  assert.equal(tangentEnds([-5e6, 40], 1, BOX), undefined)
})

test('a steep tangent stays finite and runs straight up the point, across the whole plot', () => {
  const [a, b] = tangentEnds([50, 40], 1e300, BOX)!
  assert.ok([a, b].every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)))
  assert.ok(Math.abs(a[0] - 50) < 1e-9 && Math.abs(b[0] - 50) < 1e-9)
  assert.deepEqual(
    [a[1], b[1]].sort((p, q) => p - q),
    [0, 80],
  )
})

test('the dash offset is the anchor position along the drawn line, so dashes stay on the point', () => {
  const ends = tangentEnds([50, 40], 0, BOX)!
  assert.equal(tangentDashOffset([50, 40], ends), -50)
  assert.equal(tangentDashOffset([-30, 40], ends), 30)
})

test('no tangent where the slope is undefined or not finite', () => {
  assert.equal(tangentEnds([50, 40], undefined, BOX), undefined)
  assert.equal(tangentEnds([50, 40], Number.POSITIVE_INFINITY, BOX), undefined)
  assert.equal(tangentEnds([50, 40], Number.NaN, BOX), undefined)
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
  assert.equal(traceReadout(reading, 100), 'k: x = 1, y = 0, slope = 0.000333')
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
  assert.equal(traceReadout(noise, 0.025), 'f: x = 0, y = 0, slope = -1.89e-15')
})

test('a real slope smaller than the measuring step is shown, not zeroed', () => {
  const gentle = { name: 'f', x: 1e7, y: 1, slope: 1e-7 }
  assert.equal(traceFields(gentle, 0.025).slope, '1e-7')
  assert.equal(traceFields({ ...gentle, slope: -1.48e-8 }, 0.025).slope, '-1.48e-8')
})

test('a slope is shown at a zoom far out, where a pixel is too coarse to show its y', () => {
  const reading = { name: 'f', x: 0, y: 0, slope: 0.03 }
  assert.equal(traceReadout(reading, 50), 'f: x = 0, y = 0, slope = 0.03')
})

test('a tiny value far outside the zoom does not throw', () => {
  const tiny = { name: 'f', x: 1e-300, y: 1e-250, slope: 1e-250 }
  assert.doesNotThrow(() => traceReadout(tiny, 1e-300))
})

test('snapping puts x on the grid, and removes floating-point noise from the multiple', () => {
  assert.equal(snapToStep(0.3000001, 0.1), 0.3)
  assert.equal(snapToStep(0.7, 0.1), 0.7)
  assert.equal(snapToStep(0.04, 0.1), 0)
  assert.equal(snapToStep(-0.26, 0.1), -0.3)
  assert.equal(snapToStep(1.26, 0.5), 1.5)
  assert.equal(snapToStep(0.93, 0.2), 1)
  assert.equal(snapToStep(0.123, 0.01), 0.12)
  for (let k = -20; k <= 20; k++) assert.equal(snapToStep(k * 0.01 + 0.001, 0.01), k / 100)
})

test('a step moves to the next grid line in its direction, one step from a point on the grid', () => {
  assert.equal(stepBeyond(1, 0.5, 1), 1.5)
  assert.equal(stepBeyond(1, 0.5, -1), 0.5)
  assert.equal(stepBeyond(0.3, 0.1, 1), 0.4)
  assert.equal(stepBeyond(0.3, 0.1, -1), 0.2)
  assert.equal(stepBeyond(0.37, 0.1, 1), 0.4)
  assert.equal(stepBeyond(0.37, 0.1, -1), 0.3)
  assert.equal(stepBeyond(0, 0.01, -1), -0.01)
})

test('a fixed step is the granularity chosen; Auto is a nice step about the given pixels wide', () => {
  assert.equal(gridStep(0.5, 8, 1 / 40), 0.5)
  assert.equal(gridStep('auto', 8, 1 / 40), 0.2)
  assert.equal(gridStep('auto', 4, 1 / 40), 0.1)
  assert.equal(gridStep('auto', 8, 1 / 4), 2)
})

test('only the offered steps and Auto are step choices', () => {
  for (const choice of ['auto', 1, 0.5, 0.1, 0.01]) assert.ok(isStepChoice(choice))
  for (const value of [3, '0.5', null, undefined]) assert.equal(isStepChoice(value), false)
})

test('a typed coordinate is a finite decimal number, and anything else is refused', () => {
  assert.equal(parseCoordinate('1.5'), 1.5)
  assert.equal(parseCoordinate(' -2 '), -2)
  assert.equal(parseCoordinate('+.5'), 0.5)
  assert.equal(parseCoordinate('1e-3'), 0.001)
  assert.equal(parseCoordinate(''), undefined)
  assert.equal(parseCoordinate('   '), undefined)
  assert.equal(parseCoordinate('abc'), undefined)
  assert.equal(parseCoordinate('1.2.3'), undefined)
  assert.equal(parseCoordinate('1,5'), 1.5)
  assert.equal(parseCoordinate('-0,25'), -0.25)
  assert.equal(parseCoordinate('1,5,2'), undefined)
  assert.equal(parseCoordinate('Infinity'), undefined)
  assert.equal(parseCoordinate('1e400'), undefined)
  assert.equal(parseCoordinate('1.'), 1)
  assert.equal(parseCoordinate('1.2.3'), undefined)
  assert.equal(parseCoordinate('1'.repeat(50000) + 'x'), undefined)
})

test('the x and y texts of a reading are what traceReadout joins', () => {
  const reading = { name: 'f', x: 1.23456, y: 2, slope: undefined }
  assert.deepEqual(traceFields(reading, 0.025), { x: '1.235', y: '2', slope: undefined })
})

const PLOT = { width: 400, height: 300, obstacles: [] }
const LABEL = { width: 50, height: 20 }
const withObstacles = (...obstacles: Rect[]) => ({ ...PLOT, obstacles })
const overlapArea = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const labelAt = ([x, y]: Point): Rect => ({ x, y, ...LABEL })

test('a label sits right of and below its point when it fits', () => {
  assert.deepEqual(placeLabel([100, 100], LABEL, PLOT), [110, 110])
})

test('a label flips to the left of its point at the right edge', () => {
  assert.deepEqual(placeLabel([380, 100], LABEL, PLOT), [320, 110])
})

test('a label flips above its point at the bottom edge', () => {
  assert.deepEqual(placeLabel([100, 290], LABEL, PLOT), [110, 260])
})

test('a point off the plot is taken to its edge, and the label stays inside the plot', () => {
  assert.deepEqual(placeLabel([-50, 150], LABEL, PLOT), [10, 160])
  assert.deepEqual(placeLabel([900, 900], LABEL, PLOT), [340, 270])
})

test('a label bigger than the plot sits at the top left corner', () => {
  assert.deepEqual(placeLabel([100, 100], { width: 500, height: 400 }, PLOT), [0, 0])
})

test('a control far from the point leaves the label where it would be', () => {
  const far = { x: 0, y: 0, width: 20, height: 20 }
  assert.deepEqual(placeLabel([100, 100], LABEL, withObstacles(far)), [110, 110])
})

test('a label moves to the other side when a control takes its right below spot', () => {
  const control = { x: 110, y: 110, width: 60, height: 30 }
  assert.deepEqual(placeLabel([100, 100], LABEL, withObstacles(control)), [40, 110])
})

test('a label takes a free spot beside a control when every corner beside its point is taken', () => {
  const control = { x: 130, y: 110, width: 100, height: 60 }
  const dot = { x: 194, y: 144, width: 12, height: 12 }
  const [x, y] = placeLabel([200, 150], LABEL, withObstacles(control))
  const placed = labelAt([x, y])
  assert.equal(overlapArea(placed, control), 0)
  assert.equal(overlapArea(placed, dot), 0)
  assert.ok(x >= 0 && y >= 0 && x + LABEL.width <= PLOT.width && y + LABEL.height <= PLOT.height)
})

test('a label that cannot avoid every control takes the least overlap', () => {
  const control = { x: 0, y: 0, width: 360, height: 300 }
  const [x, y] = placeLabel([100, 100], LABEL, withObstacles(control))
  assert.equal(x, 350)
  assert.equal(overlapArea(labelAt([x, y]), control), 200)
})

test('a label keeps the side it had while that side is still free', () => {
  assert.deepEqual(placeLabel([100, 100], LABEL, { ...PLOT, kept: [-60, 10] }), [40, 110])
})

test('a label leaves the side it had once a control takes that side', () => {
  const control = { x: 40, y: 110, width: 60, height: 30 }
  const area = { ...withObstacles(control), kept: [-60, 10] as Point }
  assert.deepEqual(placeLabel([100, 100], LABEL, area), [110, 110])
})

test('a view pans only as far as needed to show a value, with the margin from its edge', () => {
  // a view 100 px wide at 1 px per unit, centred on 50: 95 is pulled in to 10 px from the right edge
  assert.equal(revealedCentre(95, { centre: 50, extent: 100, scale: 1 }, 10), 55)
  assert.equal(revealedCentre(-5, { centre: 50, extent: 100, scale: 1 }, 10), 35)
})

test('a view does not pan for a value already shown, or with no view to show it in', () => {
  assert.equal(revealedCentre(30, { centre: 50, extent: 100, scale: 1 }, 10), 50)
  assert.equal(revealedCentre(500, { centre: 50, extent: 0, scale: 1 }, 10), 50)
})

test('a tap on a fixed step lands on the multiple nearest where the curve is drawn', () => {
  assert.equal(
    gridPointOn(0.4, 0.1, (x) => x * x),
    0.4,
  )
  assert.equal(
    gridPointOn(0.3000001, 0.1, (x) => x),
    0.3,
  )
})

test('a tap on a fixed step skips a multiple where the curve is not drawn', () => {
  assert.equal(
    gridPointOn(0.03, 0.1, (x) => 1 / x),
    0.1,
  )
})

test('a tap on a fixed step places nothing when no multiple nearby is drawn', () => {
  assert.equal(
    gridPointOn(0, 1, () => Number.NaN),
    undefined,
  )
})

test('grid lines are the multiples of the step in range, and end even where a step is lost to rounding', () => {
  assert.deepEqual(gridLines(-1, 1, 0.5), [-1, -0.5, 0, 0.5, 1])
  assert.deepEqual(gridLines(0.1, 0.2, 0.1), [0.1, 0.2])
  const far = gridLines(5e21 - 5, 5e21 + 5, 2)
  assert.ok(far.length > 0 && far.length <= 10)
})

test('a curve is drawn when it has a number at some sample x', () => {
  assert.equal(drawable('x ^ 2'), true)
  assert.equal(drawable('1 / x'), true)
})

test('a curve is drawn when its domain is a small or shifted part of the line', () => {
  assert.equal(drawable('sqrt(x - 3)'), true)
  assert.equal(drawable('1 / (2 * sqrt(x - 3))'), true)
  assert.equal(drawable('sqrt(x ^ 2 - 9)'), true)
  assert.equal(drawable('asin(10 * x)'), true)
  assert.equal(drawable('log(x - 5)'), true)
  assert.equal(drawable('sqrt(x - 1000.5)'), true)
})

test('a curve that is never a number, or has a free name, is not drawn', () => {
  assert.equal(drawable('sqrt(-x^2 - 1)'), false)
  assert.equal(drawable('a * x'), false)
  assert.equal(drawable('x ^ 2 - ('), false)
})

test('pi and e are read as their names in a label, and other numbers are left alone', () => {
  assert.equal(curveLabel('3.141592653589793 * x'), 'pi * x')
  assert.equal(curveLabel('2.718281828459045 ^ x'), 'e ^ x')
  assert.equal(curveLabel('13.141592653589793 * x'), '13.141592653589793 * x')
  assert.equal(curveLabel('x ^ 2'), 'x ^ 2')
})

test('a result keeps one of each curve, as the same values, however it is written', () => {
  assert.deepEqual(distinctCurves(['exp(x)', '2.718281828459045 ^ x']), ['exp(x)'])
  assert.deepEqual(distinctCurves(['x ^ 2', '2 * x', 'x ^ 2']), ['x ^ 2', '2 * x'])
})

test('two small-valued curves that differ by a tiny offset are both kept', () => {
  assert.deepEqual(distinctCurves(['1e-12 * x', '1e-12 * x + 1e-13']), [
    '1e-12 * x',
    '1e-12 * x + 1e-13',
  ])
})

test('two curves that are both zero at every sample are kept once', () => {
  assert.deepEqual(distinctCurves(['0 * x', 'x - x']), ['0 * x'])
})

test('an @ inside a name is refused in a plot, so the curve is not drawn', () => {
  assert.throws(() => plan('x@m', {}), /@/)
  assert.equal(drawable('x@m'), false)
})

test('a unit with no number is not drawn', () => {
  assert.equal(drawable('3 @m'), false)
})

const SHADE_VIEW = { x0: -5, x1: 5, span: 100, samples: 200 }

test('the shade of x^2 from 0 to 1 closes on the x axis under the curve', () => {
  const polygons = shadedPolygons((x) => x * x, [0, 1], SHADE_VIEW)
  assert.equal(polygons.length, 1)
  const [first, ...rest] = polygons[0]
  assert.deepEqual(first, [0, 0])
  assert.deepEqual(rest.at(-1), [1, 0])
  assert.ok(rest.some(([x, y]) => Math.abs(y - x * x) < 1e-9 && x > 0.5))
})

test('a shade below the axis is drawn there, and reversed bounds give the same region', () => {
  const below = shadedPolygons((x) => -x, [0, 2], SHADE_VIEW)
  assert.ok(below[0].some(([, y]) => y < 0))
  assert.deepEqual(
    shadedPolygons((x) => -x, [2, 0], SHADE_VIEW),
    below,
  )
})

test('infinite bounds shade to the edge of the view', () => {
  const polygons = shadedPolygons((x) => Math.exp(-x * x), [-Infinity, Infinity], SHADE_VIEW)
  const xs = polygons.flat().map(([x]) => x)
  assert.equal(Math.min(...xs), SHADE_VIEW.x0)
  assert.equal(Math.max(...xs), SHADE_VIEW.x1)
})

test('nothing is shaded across a pole or where the curve is undefined', () => {
  const polygons = shadedPolygons((x) => 1 / x, [-1, 1], SHADE_VIEW)
  assert.ok(polygons.length >= 1)
  for (const polygon of polygons) {
    const xs = polygon.map(([x]) => x)
    assert.ok(Math.max(...xs) <= 0 || Math.min(...xs) >= 0, `shade crosses the pole: ${xs}`)
  }
})

test('an empty interval, or one outside the view, shades nothing', () => {
  assert.deepEqual(
    shadedPolygons((x) => x, [1, 1], SHADE_VIEW),
    [],
  )
  assert.deepEqual(
    shadedPolygons((x) => x, [6, 7], SHADE_VIEW),
    [],
  )
})

const FRAME = { width: 400, height: 300, margin: 16 }

test('a view that already shows the points with a margin is left as it is', () => {
  const view = { cx: 0, cy: 0, s: 40 }
  assert.equal(viewIncluding(view, [[1, 1]], FRAME), view)
  assert.equal(viewIncluding(view, [], FRAME), view)
})

test('a point off the edge pans the view just far enough to show it, without a zoom', () => {
  assert.deepEqual(viewIncluding({ cx: 0, cy: 0, s: 40 }, [[30, 0]], FRAME), {
    cx: 25.4,
    cy: 0,
    s: 40,
  })
})

test('points too far apart for the view zoom out until they fit with the margin', () => {
  const view = viewIncluding(
    { cx: 0, cy: 0, s: 40 },
    [
      [-20, 0],
      [20, 0],
    ],
    FRAME,
  )
  assert.equal(view.s, (FRAME.width - 2 * FRAME.margin) / 40)
  assert.equal(view.cx, 0)
})

test('the view is never zoomed in to reach points that are already close together', () => {
  const view = { cx: 0, cy: 0, s: 40 }
  assert.equal(
    viewIncluding(
      view,
      [
        [-0.1, 0],
        [0.1, 0],
      ],
      FRAME,
    ),
    view,
  )
})

test('a point above the view pans the view up just far enough to show it', () => {
  assert.deepEqual(viewIncluding({ cx: 0, cy: 0, s: 40 }, [[0, 100]], FRAME), {
    cx: 0,
    cy: 96.65,
    s: 40,
  })
})

test('a point past the zoom limit leaves the view where it is', () => {
  const view = { cx: 0, cy: 0, s: 40 }
  assert.equal(
    viewIncluding(
      view,
      [
        [-1e15, 0],
        [1e15, 0],
      ],
      FRAME,
    ),
    view,
  )
})

test('a root above the view keeps the x axis in view when that zooms out at most 4 times', () => {
  const view = viewIncluding({ cx: 0, cy: 0, s: 40 }, [[1, 20]], FRAME)
  assert.ok(Math.abs(view.s - 13.4) < 1e-9, `scale ${view.s}`)
  assert.ok(Math.abs(view.cy - 10) < 1e-9, `centre ${view.cy}`)
})

test('a root far above the view is shown without the x axis when the axis would zoom out more than 4 times', () => {
  const view = viewIncluding({ cx: 0, cy: 0, s: 40 }, [[1, 1000]], FRAME)
  assert.equal(view.s, 40)
  assert.ok(Math.abs(view.cy - 996.65) < 1e-9, `centre ${view.cy}`)
})

test('a shade follows a steep rise that does not cross the axis to its end', () => {
  const polygons = shadedPolygons(Math.exp, [0, 10], { x0: 0, x1: 10, span: 5, samples: 2000 })
  assert.equal(polygons.length, 1)
  assert.equal(polygons[0].at(-1)?.[0], 10)
})

test('a shade of a steep curve that keeps its sign reaches its start', () => {
  const polygons = shadedPolygons((x) => 1 / (x * x), [0.1, 1], {
    x0: 0,
    x1: 1,
    span: 1,
    samples: 100,
  })
  assert.equal(polygons.length, 1)
  assert.equal(polygons[0][0][0], 0.1)
})

test('a curve in brackets is the same curve as the one without them', () => {
  assert.equal(canonicalCurve('(x)', {}), canonicalCurve('x', {}))
  assert.equal(canonicalCurve('((x ^ 2))', {}), canonicalCurve('x^2', {}))
})

test('brackets around a stored function name are kept, since (f) is not the function f', () => {
  const vars = { f: 'f(x) = x^2' }
  assert.notEqual(canonicalCurve('(f)', vars), canonicalCurve('f', vars))
  assert.equal(canonicalCurve('((f))', vars), canonicalCurve('(f)', vars))
})

test('a view that already shows the points is left as it is, even when the axis is off screen', () => {
  const view = { cx: 0, cy: 5, s: 40 }
  assert.equal(viewIncluding(view, [[0, 4]], FRAME), view)
})

test('a typed curve is read in the angle setting: its trigonometric names are degrees in degree mode', () => {
  assert.equal(effectiveSource({ src: 'sin(x)' }, 'rad'), 'sin(x)')
  assert.equal(effectiveSource({ src: 'sin(x)' }, 'deg'), 'sin_deg(x)')
})

test('a fixed curve, a result in radians, is never read in degrees', () => {
  assert.equal(effectiveSource({ src: 'sin(x)', fixed: true }, 'deg'), 'sin(x)')
})

test('a curve with a fraction or a big number is drawable', () => {
  assert.equal(drawable('fraction(1,3) x'), true)
  assert.equal(drawable('bignumber(2) x'), true)
})

test('a fraction or big number curve gives a number at an inexact x', () => {
  assert.ok(Math.abs(plan('fraction(1,3) x', {}).at(0.1 + 0.2, {}) - (0.1 + 0.2) / 3) < 1e-12)
  assert.ok(Math.abs(plan('fraction(1,3) x', {}).at(Math.PI, {}) - Math.PI / 3) < 1e-12)
  assert.ok(Math.abs(plan('bignumber(2) sin(x)', {}).at(Math.PI / 2, {}) - 2) < 1e-12)
  assert.ok(Math.abs(plan('fraction(1,3)+x', {}).at(Math.PI, {}) - (1 / 3 + Math.PI)) < 1e-12)
})

test('a stored fraction or big number passed as a variable still gives a number at an inexact x', () => {
  const curve = plan('k*x', { k: 'fraction(1,3)' })
  assert.ok(Math.abs(curve.at(0.1 + 0.2, {}) - (0.1 + 0.2) / 3) < 1e-12)
})

test('a fraction inside a big number curve gives a number at an inexact x', () => {
  assert.equal(drawable('bignumber(fraction(1,3)) x'), true)
  assert.ok(
    Math.abs(plan('bignumber(fraction(1,3)) x', {}).at(0.1 + 0.2, {}) - (0.1 + 0.2) / 3) < 1e-12,
  )
})

const assertClose = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) <= 1e-12 * Math.max(1, Math.abs(expected)), `${actual}`)

test('fraction(x, 2) gives its value at an inexact x', () => {
  assertClose(plan('fraction(x, 2)', {}).at(Math.PI, {}), Math.PI / 2)
})

test('fraction(2x, 3) gives its value at an inexact x', () => {
  assertClose(plan('fraction(2x, 3)', {}).at(Math.PI, {}), (2 * Math.PI) / 3)
})

test('fraction(1, x) gives its value at an inexact x', () => {
  assertClose(plan('fraction(1, x)', {}).at(Math.PI, {}), 1 / Math.PI)
})

test('a stored fraction of its parameter plots as a curve at an inexact x', () => {
  assertClose(plan('f(x)', { f: 'f(t) = fraction(t, 2)' }).at(Math.PI, {}), Math.PI / 2)
})

test('fraction(pi, 2) x gives its value at an inexact x', () => {
  assertClose(plan('fraction(pi, 2) x', {}).at(2, {}), Math.PI)
})

test('number of a big number quotient is its whole value', () => {
  assertClose(
    plan('number(factorial(bignumber(200))/factorial(bignumber(199))) x', {}).at(1, {}),
    200,
  )
})

test('number of a big power quotient is its whole value', () => {
  assertClose(plan('number(bignumber(10)^400/bignumber(10)^399) x', {}).at(1, {}), 10)
})

test('a big number difference keeps its tiny part', () => {
  const tiny = plan('number(bignumber("1.00000000000000000001")-bignumber(1)) x', {}).at(1, {})
  assertClose(tiny, 1e-20)
})

test('numeric with a BigNumber type gives a number at an inexact x', () => {
  assertClose(plan('numeric(2, "BigNumber") x', {}).at(Math.PI, {}), 2 * Math.PI)
})

test('a fraction passed to map plots as a curve at an inexact x', () => {
  assertClose(plan('map([1, 2], fraction)[2] x', {}).at(Math.PI, {}), 2 * Math.PI)
})

test('a stored function whose parameter is named number plots at an inexact x', () => {
  assertClose(plan('f', { f: 'f(number) = fraction(1, 2) number' }).at(Math.PI, {}), Math.PI / 2)
})

test('a closed condition on a big number keeps its boolean value at an inexact x', () => {
  assertClose(plan('isFinite(bignumber("1e400")) ? x : 2*x', {}).at(1, {}), 1)
})

test('a random condition is drawn fresh at each evaluation, not frozen when the curve is planned', () => {
  const curve = plan('(random() < 0.5) ? x : -x', {})
  const signs = new Set(Array.from({ length: 200 }, () => curve.at(1, {})))
  assert.deepEqual([...signs].sort(), [-1, 1])
})

test('a fraction whose text is chosen by x gives its value at an inexact x', () => {
  assertClose(plan('number(fraction(x > 0 ? "1/2" : "1/3")) x', {}).at(Math.PI, {}), Math.PI / 2)
  assertClose(plan('fraction(x > 0 ? "1/2" : "1/3") x', {}).at(Math.PI, {}), Math.PI / 2)
  assertClose(plan('fraction(x > 0 ? "1/2" : "1/3") x', {}).at(-Math.PI, {}), -Math.PI / 3)
})

test('a big number whose text is chosen by x gives its value at an inexact x', () => {
  assertClose(plan('bignumber(x > 0 ? "1.5" : "2.5") x', {}).at(Math.PI, {}), 1.5 * Math.PI)
})
