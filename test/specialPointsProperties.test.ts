import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import type { Sampler } from '../src/graph.ts'
import {
  findSpecialPoints,
  MAX_POINTS_PER_CURVE,
  type SpecialPoint,
  type SpecialView,
} from '../src/specialPoints.ts'

// one fixed seed for every property, so CI generates the same inputs on every run
const SEED = propertySeed(20261224)
const RUNS = propertyRuns(100)
const VIEW: SpecialView = { x0: -8, x1: 8, y0: -200, y1: 200, columns: 600 }

const near = (actual: number, expected: number, tolerance = 1e-6) =>
  Math.abs(actual - expected) <= tolerance

const nonZero = fc.integer({ min: -6, max: 6 }).filter((n) => n !== 0)
const kindsOf = (points: readonly SpecialPoint[], kind: SpecialPoint['kind']) =>
  points.filter((p) => p.kind === kind)

test('a product of two distinct linear factors has its two zeros and one extremum between them', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: -6, max: 3 }),
      fc.integer({ min: 1, max: 4 }),
      nonZero,
      (low, gap, a) => {
        const high = low + gap
        const f: Sampler = (x) => a * (x - low) * (x - high)
        const points = findSpecialPoints([f], VIEW)
        const zeros = kindsOf(points, 'zero').map((p) => p.x)
        assert.equal(zeros.length, 2)
        assert.ok(near(zeros[0], low) && near(zeros[1], high))
        const [extremum] = [...kindsOf(points, 'minimum'), ...kindsOf(points, 'maximum')]
        assert.ok(extremum && near(extremum.x, (low + high) / 2))
        assert.ok(near(extremum.y, (-a * gap * gap) / 4, 1e-6))
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a line has exactly one zero, at its root in view, and no extremum', () => {
  fc.assert(
    fc.property(fc.integer({ min: -5, max: 5 }), nonZero, (root, a) => {
      const points = findSpecialPoints([(x) => a * (x - root)], VIEW)
      assert.equal(points.length, 1)
      assert.equal(points[0].kind, 'zero')
      assert.ok(near(points[0].x, root))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a parabola that never reaches the axis has its one extremum and no zero', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: -5, max: 5 }),
      nonZero,
      fc.integer({ min: 1, max: 50 }),
      (centre, a, lift) => {
        const f: Sampler = (x) => a * (x - centre) ** 2 + Math.sign(a) * lift
        const points = findSpecialPoints([f], VIEW)
        assert.equal(kindsOf(points, 'zero').length, 0)
        const extrema = [...kindsOf(points, 'minimum'), ...kindsOf(points, 'maximum')]
        assert.equal(extrema.length, 1)
        assert.ok(near(extrema[0].x, centre))
        assert.ok(near(extrema[0].y, Math.sign(a) * lift, 1e-6))
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a curve drawn twice in two forms has no intersections', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: -9, max: 9 }),
      fc.integer({ min: -9, max: 9 }),
      fc.integer({ min: -9, max: 9 }),
      (c0, c1, c2) => {
        const expanded: Sampler = (x) => c2 * x * x + c1 * x + c0
        const nested: Sampler = (x) => c0 + x * (c1 + c2 * x)
        const points = findSpecialPoints([expanded, nested], VIEW)
        assert.deepEqual(kindsOf(points, 'intersection'), [])
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('two lines meet once where they cross in view, and never when parallel', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: -4, max: 4 }),
      fc.integer({ min: -4, max: 4 }),
      fc.integer({ min: -4, max: 4 }),
      fc.integer({ min: -4, max: 4 }),
      (a, b, c, d) => {
        // y = a t + c and y = b t + d meet where (a - b) t = d - c
        const first: Sampler = (t) => a * t + c
        const second: Sampler = (t) => b * t + d
        const crossings = kindsOf(findSpecialPoints([first, second], VIEW), 'intersection')
        if (a === b) {
          assert.deepEqual(crossings, [])
          return
        }
        const meet = (d - c) / (a - b)
        if (Math.abs(meet) > 7) return
        assert.equal(crossings.length, 1)
        assert.ok(near(crossings[0].x, meet))
        assert.ok(near(crossings[0].y, a * meet + c))
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a dense curve shows no more than the cap, and every point is in view', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 60 }), fc.integer({ min: -20, max: 0 }), (k, shift) => {
      const dense: Sampler = (x) => Math.sin(k * x) + shift / 100
      const view: SpecialView = { x0: -50, x1: 50, y0: -2, y1: 2, columns: 600 }
      const points = findSpecialPoints([dense], view)
      assert.ok(points.length <= MAX_POINTS_PER_CURVE)
      for (const p of points) {
        assert.ok(p.x >= view.x0 && p.x <= view.x1)
        assert.ok(p.y >= view.y0 && p.y <= view.y1)
      }
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a cusp at a short decimal position, with any offset and exponent, is marked exactly at its minimum and maximum', () => {
  const positions = fc.integer({ min: -40, max: 40 }).map((n) => n / 10)
  const exponents = fc.constantFrom(1 / 6, 1 / 5, 1 / 3, 1 / 2, 1)
  fc.assert(
    fc.property(positions, fc.integer({ min: -5, max: 5 }), exponents, (p, q, e) => {
      const cusp: Sampler = (x) => q + Math.abs(x - p) ** e
      // a turn on the axis reads as a zero, so a cusp with q = 0 is marked as one
      const points = findSpecialPoints([cusp], VIEW)
      const [minimum] = kindsOf(points, q === 0 ? 'zero' : 'minimum')
      assert.ok(minimum, `no minimum for p=${p} q=${q} e=${e}`)
      assert.ok(near(minimum.x, p, 1e-9), `minimum at ${minimum.x}, expected ${p}`)
      assert.ok(near(minimum.y, q, 1e-9), `minimum y ${minimum.y}, expected ${q}`)
      const negated: Sampler = (x) => -cusp(x)
      const [maximum] = kindsOf(findSpecialPoints([negated], VIEW), q === 0 ? 'zero' : 'maximum')
      assert.ok(maximum, `no maximum for p=${p} q=${q} e=${e}`)
      assert.ok(near(maximum.x, p, 1e-9), `maximum at ${maximum.x}, expected ${p}`)
      assert.ok(near(maximum.y, -q, 1e-9), `maximum y ${maximum.y}, expected ${-q}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
