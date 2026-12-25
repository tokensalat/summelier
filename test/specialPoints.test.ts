import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plan, type Sampler } from '../src/graph.ts'
import {
  findSpecialPoints,
  nearestSpecial,
  neighbourSpecial,
  specialName,
  type SpecialPoint,
  type SpecialView,
} from '../src/specialPoints.ts'

/** A plotted curve of `src` as a sampler, with no sliders. */
function sampler(src: string): Sampler {
  const curve = plan(src, {})
  return (x) => curve.at(x, {})
}

const view = (x0: number, x1: number, y0: number, y1: number, columns = 600): SpecialView => ({
  x0,
  x1,
  y0,
  y1,
  columns,
})

const WIDE = view(-5, 5, -10, 10)

/** The points of one kind on the curve at `index`, sorted by x. */
function kindOf(points: readonly SpecialPoint[], kind: SpecialPoint['kind'], index = 0) {
  return points
    .filter((p) => p.kind === kind && p.curve === index && p.other === undefined)
    .sort((a, b) => a.x - b.x)
}

const xsOf = (points: readonly SpecialPoint[]) => points.map((p) => p.x)
const near = (actual: number, expected: number, tolerance = 1e-6) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${actual} to be within ${tolerance} of ${expected}`,
  )

test('a line that crosses the axis has one zero, at the crossing and with y exactly 0', () => {
  const [zero, ...rest] = kindOf(findSpecialPoints([sampler('x - 1')], WIDE), 'zero')
  assert.equal(rest.length, 0)
  near(zero.x, 1)
  assert.equal(zero.y, 0)
})

test('a curve that touches the axis is one zero, not a zero and an extremum', () => {
  const points = findSpecialPoints([sampler('x^2')], WIDE)
  assert.deepEqual(xsOf(kindOf(points, 'zero')).length, 1)
  near(kindOf(points, 'zero')[0].x, 0)
  assert.equal(kindOf(points, 'minimum').length, 0)
})

test('a parabola touching the axis away from 0 is one zero there', () => {
  const zeros = kindOf(findSpecialPoints([sampler('(x-1)^2')], WIDE), 'zero')
  assert.equal(zeros.length, 1)
  near(zeros[0].x, 1)
})

test('a cubic gives its three zeros, a maximum and a minimum', () => {
  const points = findSpecialPoints([sampler('x^3 - 3x')], view(-3, 3, -10, 10))
  const zeros = kindOf(points, 'zero')
  assert.equal(zeros.length, 3)
  near(zeros[0].x, -Math.sqrt(3))
  near(zeros[1].x, 0)
  near(zeros[2].x, Math.sqrt(3))
  const [maximum] = kindOf(points, 'maximum')
  near(maximum.x, -1)
  near(maximum.y, 2)
  const [minimum] = kindOf(points, 'minimum')
  near(minimum.x, 1)
  near(minimum.y, -2)
})

test('a minimum above the axis is an extremum with its value as y', () => {
  const [minimum] = kindOf(findSpecialPoints([sampler('x^2 - 2')], WIDE), 'minimum')
  near(minimum.x, 0)
  near(minimum.y, -2)
})

test('a pole is not a zero or an extremum', () => {
  assert.deepEqual(findSpecialPoints([sampler('1/x')], WIDE), [])
})

test('a curve crossing a pole meets it only where the values are equal', () => {
  const points = findSpecialPoints([sampler('1/x'), sampler('x')], WIDE)
  assert.deepEqual(
    points.filter((p) => p.kind === 'intersection').map((p) => Math.round(p.x)),
    [-1, 1],
  )
  assert.equal(points.filter((p) => p.kind === 'zero' && p.curve === 0).length, 0)
})

test('a flat zero of a higher power is found once, at 0', () => {
  const zeros = kindOf(findSpecialPoints([sampler('x^4')], WIDE), 'zero')
  assert.equal(zeros.length, 1)
  near(zeros[0].x, 0)
})

test('a corner at a zero, as abs(x) has, is found once', () => {
  const zeros = kindOf(findSpecialPoints([sampler('abs(x)')], WIDE), 'zero')
  assert.equal(zeros.length, 1)
  near(zeros[0].x, 0)
})

test('a removable 0/0 such as sin(x)/x has zeros at its roots but no point at the hole', () => {
  const zeros = kindOf(findSpecialPoints([sampler('sin(x)/x')], view(-10, 10, -2, 2)), 'zero')
  assert.deepEqual(
    zeros.map((z) => Math.round(z.x / Math.PI)),
    [-3, -2, -1, 1, 2, 3],
  )
})

test('a tangent across its poles has only its zero at 0', () => {
  const points = findSpecialPoints([sampler('tan(x)')], view(-1.4, 1.4, -10, 10))
  assert.deepEqual(xsOf(kindOf(points, 'zero')).length, 1)
  near(kindOf(points, 'zero')[0].x, 0)
  assert.equal(points.length, 1)
})

test('a jump is not a zero: sign(x) and floor(x) are marked nowhere', () => {
  assert.deepEqual(findSpecialPoints([sampler('sign(x)')], WIDE), [])
  assert.deepEqual(findSpecialPoints([sampler('floor(x)')], WIDE), [])
})

test('a constant zero or a flat stretch gives no marker', () => {
  assert.deepEqual(findSpecialPoints([sampler('x*0')], WIDE), [])
  assert.deepEqual(findSpecialPoints([sampler('2')], WIDE), [])
})

test('identical curves give no intersections, however they are written', () => {
  const points = findSpecialPoints([sampler('x^2'), sampler('x*x')], WIDE)
  assert.deepEqual(
    points.filter((p) => p.kind === 'intersection'),
    [],
  )
})

test('two curves that cross give one intersection each, with the first and second curve', () => {
  const points = findSpecialPoints([sampler('x^2 - 2'), sampler('x')], WIDE)
  const crossings = points.filter((p) => p.kind === 'intersection')
  assert.equal(crossings.length, 2)
  const [first, second] = crossings.sort((a, b) => a.x - b.x)
  near(first.x, -1)
  near(first.y, -1)
  assert.equal(first.curve, 0)
  assert.equal(first.other, 1)
  near(second.x, 2)
  near(second.y, 2)
})

test('a tangential intersection is found once', () => {
  const crossings = findSpecialPoints([sampler('x^2'), sampler('2x - 1')], WIDE).filter(
    (p) => p.kind === 'intersection',
  )
  assert.equal(crossings.length, 1)
  near(crossings[0].x, 1)
  near(crossings[0].y, 1)
})

test('a zero outside the view is not a point in view', () => {
  assert.deepEqual(findSpecialPoints([sampler('x - 10')], WIDE), [])
})

test('an intersection outside the view is not a point in view', () => {
  const points = findSpecialPoints([sampler('x^2'), sampler('100')], WIDE)
  assert.deepEqual(
    points.filter((p) => p.kind === 'intersection'),
    [],
  )
})

test('sqrt is marked at its zero inside the domain, but not at the domain edge', () => {
  assert.deepEqual(findSpecialPoints([sampler('sqrt(x)')], WIDE), [])
  const zeros = kindOf(findSpecialPoints([sampler('sqrt(x)-1')], WIDE), 'zero')
  assert.equal(zeros.length, 1)
  near(zeros[0].x, 1)
})

test('log (natural, as math.js reads ln) has its zero at 1 and nothing at its edge at 0', () => {
  const zeros = kindOf(findSpecialPoints([sampler('log(x)')], view(-3, 3, -10, 10)), 'zero')
  assert.equal(zeros.length, 1)
  near(zeros[0].x, 1)
})

test('a curve too dense to read gives no markers rather than clutter', () => {
  assert.deepEqual(findSpecialPoints([sampler('sin(50*x)')], view(-50, 50, -10, 10)), [])
})

test('a few periods of a sine are all marked', () => {
  const points = findSpecialPoints([sampler('sin(x)')], view(-5, 5, -2, 2))
  assert.equal(kindOf(points, 'zero').length, 3)
  assert.equal(kindOf(points, 'maximum').length, 2)
  assert.equal(kindOf(points, 'minimum').length, 2)
})

test('an undefined curve is skipped and keeps the index of the others', () => {
  const points = findSpecialPoints([undefined, sampler('x - 1')], WIDE)
  assert.equal(points.length, 1)
  assert.equal(points[0].curve, 1)
})

test('nearestSpecial takes the closest mark within reach, or none', () => {
  const marks = [
    { x: 0, y: 0, kind: 'zero' as const },
    { x: 3, y: 0, kind: 'zero' as const },
  ]
  const reach = { reach: 1, tie: 0 }
  assert.equal(nearestSpecial([0.5, 0.5], marks, reach)?.x, 0)
  assert.equal(nearestSpecial([2, 0], marks, reach)?.x, 3)
  assert.equal(nearestSpecial([1.5, 0], marks, reach), undefined)
})

test('nearestSpecial cycles marks that lie in the same place, one tap at a time', () => {
  const marks = [
    { x: 0, y: 0, kind: 'zero' as const },
    { x: 0, y: 0, kind: 'intersection' as const },
    { x: 3, y: 0, kind: 'zero' as const },
  ]
  const tap = { reach: 1, tie: 0.01 }
  const first = nearestSpecial([0, 0], marks, tap)
  const second = nearestSpecial([0, 0], marks, { ...tap, after: first })
  const third = nearestSpecial([0, 0], marks, { ...tap, after: second })
  assert.equal(first?.kind, 'zero')
  assert.equal(second?.kind, 'intersection')
  assert.equal(third, first)
})

test('nearestSpecial prefers the nearest mark, not one that only ties within the tie', () => {
  const marks = [
    { x: 0, y: 0, kind: 'zero' as const },
    { x: 0.5, y: 0, kind: 'zero' as const },
  ]
  const after = marks[0]
  assert.equal(nearestSpecial([0.5, 0], marks, { reach: 1, tie: 0.01, after })?.x, 0.5)
})

test('neighbourSpecial finds the next mark in a direction, strictly beyond x', () => {
  const marks = [{ x: -2 }, { x: 0 }, { x: 4 }]
  assert.equal(neighbourSpecial(0, marks, 1)?.x, 4)
  assert.equal(neighbourSpecial(0, marks, -1)?.x, -2)
  assert.equal(neighbourSpecial(4, marks, 1), undefined)
  assert.equal(neighbourSpecial(1, marks, -1)?.x, 0)
})

test('specialName names the kind and the curves it is on', () => {
  assert.equal(specialName('zero', ['x^2']), 'Zero of x^2')
  assert.equal(specialName('maximum', ['sin(x)']), 'Maximum of sin(x)')
  assert.equal(specialName('minimum', ['x^2']), 'Minimum of x^2')
  assert.equal(specialName('intersection', ['x^2', 'x']), 'Intersection of x^2 and x')
})

test('a curve with a slider is marked at the slider value', () => {
  const curve = plan('a*x - 2', {})
  const at = (x: number) => curve.at(x, { a: 2 })
  const zeros = kindOf(findSpecialPoints([at], WIDE), 'zero')
  near(zeros[0].x, 1)
})

test('a zero of x^5 is found: a tiny value near 0 is not rounding noise on a view this tall', () => {
  const zeros = kindOf(findSpecialPoints([sampler('x^5')], view(-8, 8, -10, 10)), 'zero')
  assert.equal(zeros.length, 1)
  near(zeros[0].x, 0)
})

test('a zero of exp(x)-2 is found on a wide view, where the curve is huge at its right edge', () => {
  const zeros = kindOf(findSpecialPoints([sampler('exp(x)-2')], view(-40, 40, -10, 10)), 'zero')
  assert.equal(zeros.length, 1)
  near(zeros[0].x, Math.log(2))
})

test('rounding error in sin(x)^2+cos(x)^2-1 is not marked as zeros or extrema', () => {
  assert.deepEqual(findSpecialPoints([sampler('sin(x)^2+cos(x)^2-1')], WIDE), [])
})

test('a pole next to a parabola does not hide the parabola extremum', () => {
  const [minimum] = kindOf(findSpecialPoints([sampler('1/(x-0.1)+x')], WIDE), 'minimum')
  near(minimum.x, 1.1)
  near(minimum.y, 2.1)
})

test('an extremum a millionth of the view height from 0 is a zero', () => {
  const points = findSpecialPoints([sampler('x^2 + 0.000000001')], WIDE)
  assert.equal(kindOf(points, 'minimum').length, 0)
  const [zero] = kindOf(points, 'zero')
  near(zero.x, 0)
  assert.equal(zero.y, 0)
})

test('a simple curve keeps its own zero and its crossing with a dense curve', () => {
  const points = findSpecialPoints([sampler('sin(5*x)'), sampler('50*(x - 3)')], WIDE)
  assert.equal(kindOf(points, 'zero', 0).length, 0)
  const [zero] = kindOf(points, 'zero', 1)
  near(zero.x, 3)
  const crossings = points.filter((p) => p.kind === 'intersection')
  assert.equal(crossings.length, 1)
  assert.equal(crossings[0].curve, 0)
  assert.equal(crossings[0].other, 1)
})

test('a dense curve is skipped before its turns are refined, so sampling it stays cheap', () => {
  let calls = 0
  const dense: Sampler = (x) => {
    calls++
    return Math.sin(50 * x)
  }
  assert.deepEqual(findSpecialPoints([dense], view(-50, 50, -10, 10)), [])
  assert.ok(calls < 5000, `sampled ${calls} times`)
})

test('a curve with a corner maximum, as -abs(x)+1 has, is found once at 0', () => {
  const maxima = kindOf(findSpecialPoints([sampler('1-abs(x)')], WIDE), 'maximum')
  assert.equal(maxima.length, 1)
  near(maxima[0].x, 0)
})

test('a tangent across many poles keeps its zeros: the poles do not count toward the cap', () => {
  const zeros = kindOf(findSpecialPoints([sampler('tan(x)')], view(-20, 20, -2, 2)), 'zero')
  assert.equal(zeros.length, 13)
  zeros.forEach((zero, i) => near(zero.x, (i - 6) * Math.PI))
})

test('a curve crossing a tangent at its 13 zeros keeps all 13 intersections', () => {
  const crossings = findSpecialPoints(
    [sampler('tan(x)'), sampler('0')],
    view(-20, 20, -2, 2),
  ).filter((p) => p.kind === 'intersection')
  assert.equal(crossings.length, 13)
})

test('a minimum with a vertical slope at its foot, as 1+abs(x)^(1/5) has, is found at 0', () => {
  const [minimum] = kindOf(findSpecialPoints([sampler('1+abs(x)^(1/5)')], WIDE), 'minimum')
  near(minimum.x, 0)
  assert.equal(minimum.y, 1)
})

test('a cusp at 2.5 is marked at 2.5, with its exact value', () => {
  const [minimum] = kindOf(findSpecialPoints([sampler('1+abs(x-2.5)^(1/3)')], WIDE), 'minimum')
  assert.equal(minimum.x, 2.5)
  assert.equal(minimum.y, 1)
})

test('a cusp maximum at 1 is marked at 1, with its exact value', () => {
  const [maximum] = kindOf(findSpecialPoints([sampler('2-abs(x-1)^(1/5)')], WIDE), 'maximum')
  assert.equal(maximum.x, 1)
  assert.equal(maximum.y, 2)
})

test('a cusp with a 1/6 power is marked at its exact minimum and maximum', () => {
  const [minimum] = kindOf(findSpecialPoints([sampler('1+abs(x)^(1/6)')], WIDE), 'minimum')
  assert.equal(minimum.x, 0)
  assert.equal(minimum.y, 1)
  const [maximum] = kindOf(findSpecialPoints([sampler('2-abs(x-1)^(1/6)')], WIDE), 'maximum')
  assert.equal(maximum.x, 1)
  assert.equal(maximum.y, 2)
})

test('a cusp with a 0.17 power at 2.5 is marked at its exact minimum', () => {
  const [minimum] = kindOf(findSpecialPoints([sampler('1+abs(x-2.5)^0.17')], WIDE), 'minimum')
  assert.equal(minimum.x, 2.5)
  assert.equal(minimum.y, 1)
})

test('a cusp at a position of seven significant digits is marked exactly', () => {
  const [minimum] = kindOf(
    findSpecialPoints([sampler('1+abs(x-1.2345678)^(1/5)')], WIDE),
    'minimum',
  )
  assert.equal(minimum.x, 1.2345678)
  assert.equal(minimum.y, 1)
})

test('a cusp at pi, which has no short decimal, is marked within floating point reach', () => {
  const [minimum] = kindOf(findSpecialPoints([sampler('1+abs(x-pi)^(1/5)')], WIDE), 'minimum')
  near(minimum.x, Math.PI, 1e-9)
  assert.ok(minimum.y - 1 < 2e-3, `y ${minimum.y} is more than 2e-3 above 1`)
})

test('a pole, a jump or a log singularity is marked nowhere, even beside a cusp-like turn', () => {
  assert.deepEqual(findSpecialPoints([sampler('1/x^2')], WIDE), [])
  assert.deepEqual(findSpecialPoints([sampler('5-log(abs(x))')], WIDE), [])
  assert.deepEqual(findSpecialPoints([sampler('floor(x)')], WIDE), [])
})
