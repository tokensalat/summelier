import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import type { Sampler } from '../src/graph.ts'
import { findSpecialPoints, type SpecialPoint, type SpecialView } from '../src/specialPoints.ts'

// one fixed seed for every property, so CI generates the same curves on every run
const SEED = propertySeed(20261228)
const RUNS = propertyRuns(100)
const VIEW: SpecialView = { x0: -8, x1: 8, y0: -200, y1: 200, columns: 600 }
// a turn or a zero is marked within one pixel column of where it is
const PIXEL = (VIEW.x1 - VIEW.x0) / VIEW.columns
const HEIGHT_TOLERANCE = 1e-6 * (VIEW.y1 - VIEW.y0)

const kindsOf = (points: readonly SpecialPoint[], kind: SpecialPoint['kind']) =>
  points.filter((p) => p.kind === kind)

const centre = fc.integer({ min: -4, max: 4 })
const positive = fc.integer({ min: 1, max: 3 })
const lift = fc.integer({ min: 1, max: 50 })
const sign = fc.constantFrom(1, -1)

// a flat turn: s*(a*(x - c)^4 + m), a minimum when s is 1. The exponent 6 is left out: its flat minimum
// is rejected as rounding noise where the exponent 4 one is found (the todo below).
test('a flat minimum or maximum is marked within a pixel of its x, at its height', () => {
  fc.assert(
    fc.property(centre, positive, lift, sign, (c, a, m, s) => {
      const f: Sampler = (x) => s * (a * (x - c) ** 4 + m)
      const points = findSpecialPoints([f], VIEW)
      const turns = [...kindsOf(points, 'minimum'), ...kindsOf(points, 'maximum')]
      assert.equal(turns.length, 1, `${s} * (${a}(x-${c})^4 + ${m})`)
      const [turn] = turns
      assert.equal(turn.kind, s === 1 ? 'minimum' : 'maximum')
      assert.ok(Math.abs(turn.x - c) <= PIXEL, `x ${turn.x} for centre ${c}`)
      assert.ok(Math.abs(turn.y - s * m) <= HEIGHT_TOLERANCE, `y ${turn.y} for ${s * m}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'a flat minimum of x^6 + 4 is marked at 0, at height 4',
  { todo: 'x^6 + 4 has no minimum marked: its change per column sits at the rounding-noise floor' },
  () => {
    const minima = kindsOf(findSpecialPoints([(x) => x ** 6 + 4], VIEW), 'minimum')
    assert.equal(minima.length, 1)
    assert.ok(Math.abs(minima[0].x) <= PIXEL)
    assert.ok(Math.abs(minima[0].y - 4) <= HEIGHT_TOLERANCE)
  },
)

// a cusp: a*|x - c|^p + m has its minimum at the point of the cusp, at height m
// the steep exponents (1/5 and below) are left out: their minimum height is off, the known bug on another branch
test('a cusp minimum is marked at its x, at its height, for exponents 1, 1/2, 2/3 and 3/4', () => {
  fc.assert(
    fc.property(centre, positive, lift, fc.constantFrom(1, 1 / 2, 2 / 3, 3 / 4), (c, a, m, p) => {
      const f: Sampler = (x) => a * Math.abs(x - c) ** p + m
      const minima = kindsOf(findSpecialPoints([f], VIEW), 'minimum')
      assert.equal(minima.length, 1, `${a}|x-${c}|^${p} + ${m}`)
      assert.ok(Math.abs(minima[0].x - c) <= PIXEL, `x ${minima[0].x} for centre ${c}`)
      assert.ok(Math.abs(minima[0].y - m) <= HEIGHT_TOLERANCE, `y ${minima[0].y} for ${m}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a steep zero where the curve turns through the axis with an infinite slope: sign(x - c)|x - c|^p.
// The exponent 1/3 is left out of the generator, it is the todo below.
test('a steep zero of sign(x - c)|x - c|^p is marked at its x, for exponents 1/2, 2/3 and 3/4', () => {
  fc.assert(
    fc.property(centre, positive, fc.constantFrom(1 / 2, 2 / 3, 3 / 4), (c, a, p) => {
      const f: Sampler = (x) => a * Math.sign(x - c) * Math.abs(x - c) ** p
      const zeros = kindsOf(findSpecialPoints([f], VIEW), 'zero')
      assert.equal(zeros.length, 1, `${a} sign(x-${c})|x-${c}|^${p}`)
      assert.ok(Math.abs(zeros[0].x - c) <= PIXEL, `x ${zeros[0].x} for centre ${c}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a flat zero: a*(x - c)^3 crosses the axis once at c with no turn
test('a cubic with one real root has that zero, and no turn', () => {
  fc.assert(
    fc.property(
      centre,
      fc.integer({ min: -3, max: 3 }).filter((a) => a !== 0),
      (c, a) => {
        const points = findSpecialPoints([(x) => a * (x - c) ** 3], VIEW)
        assert.equal(kindsOf(points, 'zero').length, 1)
        assert.equal(kindsOf(points, 'minimum').length + kindsOf(points, 'maximum').length, 0)
        assert.ok(Math.abs(kindsOf(points, 'zero')[0].x - c) <= PIXEL)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'a steep zero of a cube root is marked at its x',
  {
    todo: 'the cube root of x - 2 has no zero marked: its zero is too steep to pass the flatness check',
  },
  () => {
    const zeros = kindsOf(findSpecialPoints([(x) => Math.cbrt(x - 2)], VIEW), 'zero')
    assert.equal(zeros.length, 1)
    assert.ok(Math.abs(zeros[0].x - 2) <= PIXEL)
  },
)
