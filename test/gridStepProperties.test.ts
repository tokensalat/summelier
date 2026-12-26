import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { gridLines, niceStep, snapToStep, stepBeyond } from '../src/graph.ts'

// one fixed seed for every property, so CI generates the same values on every run
const SEED = propertySeed(20261229)
const RUNS = propertyRuns(200)

const step = fc.constantFrom(0.001, 0.01, 0.1, 0.5, 1, 2, 5)
const index = fc.integer({ min: -2000, max: 2000 })
const direction = fc.constantFrom(1 as const, -1 as const)
const offset = fc.constantFrom(0.3, -0.3)
// the grid's own writing of a multiple of the step, exact to the decimals of the step
const multiple = (i: number, gridStep: number) => Number((i * gridStep).toFixed(6))

test('the nice step is at least the width asked for, and at most 2.5 times it', () => {
  fc.assert(
    fc.property(fc.double({ min: 1e-6, max: 1e6, noNaN: true, noDefaultInfinity: true }), (min) => {
      const nice = niceStep(min)
      assert.ok(nice >= min, `${nice} for ${min}`)
      assert.ok(nice <= 2.5 * min * (1 + 1e-12), `${nice} for ${min}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a step from a point on the grid moves exactly one grid line, either way', () => {
  fc.assert(
    fc.property(step, index, direction, (s, i, d) => {
      assert.equal(stepBeyond(multiple(i, s), s, d), multiple(i + d, s))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a step from a point between grid lines lands on the grid line beyond it in that direction', () => {
  fc.assert(
    fc.property(step, index, direction, offset, (s, i, d, part) => {
      const x = multiple(i, s) + part * s
      const beyond = d > 0 ? (part > 0 ? i + 1 : i) : part > 0 ? i : i - 1
      assert.equal(stepBeyond(x, s, d), multiple(beyond, s))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'a step down from a point just below a grid line moves below it',
  {
    todo: 'stepBeyond(-15.900000000000002, 0.1, -1) is -15.9, which is above x: the division rounds onto the grid line',
  },
  () => {
    const x = -15.900000000000002
    assert.ok(stepBeyond(x, 0.1, -1) < x, `landed on ${stepBeyond(x, 0.1, -1)}`)
  },
)

test(
  'a step up from a point just above a grid line moves above it',
  {
    todo: 'stepBeyond(4.1000000000000005, 0.1, 1) is 4.1, which is below x: the division rounds onto the grid line',
  },
  () => {
    const x = 4.1000000000000005
    assert.ok(stepBeyond(x, 0.1, 1) > x, `landed on ${stepBeyond(x, 0.1, 1)}`)
  },
)

test('snapping lands on the grid line nearest x', () => {
  fc.assert(
    fc.property(
      step,
      fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }),
      (s, x) => {
        const snapped = snapToStep(x, s)
        assert.ok(Math.abs(snapped - x) <= s / 2 + 1e-9, `${snapped} for ${x} step ${s}`)
        assert.ok(Math.abs(snapped / s - Math.round(snapped / s)) < 1e-6)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('grid lines in a small range are every grid line inside it, in order', () => {
  fc.assert(
    fc.property(step, index, fc.integer({ min: 0, max: 150 }), (s, i, span) => {
      const from = multiple(i, s) + 0.5 * s
      const to = multiple(i + span, s) + 0.5 * s
      const lines = gridLines(from, to, s)
      assert.equal(lines.length, span)
      lines.forEach((line, k) => assert.ok(Math.abs(line - multiple(i + 1 + k, s)) < 1e-9))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'a fixed step draws its grid lines across the whole view, not only the first 200',
  {
    todo: 'gridLines caps at 200 lines from the left edge, so gridLines(0, 10, 0.01) ends at 1.99',
  },
  () => {
    const lines = gridLines(0, 10, 0.01)
    assert.equal(lines.length, 1001)
    assert.ok(Math.abs(lines.at(-1)! - 10) < 1e-9)
  },
)

test(
  'a grid line exactly on the left edge of the view is drawn',
  {
    todo: 'gridLines drops the line at -29.9 because -29.9 / 0.1 rounds to -298.99999999999994',
  },
  () => {
    const lines = gridLines(-29.9, -29.5, 0.1)
    assert.ok(
      lines.some((line) => Math.abs(line + 29.9) < 1e-9),
      `lines ${lines}`,
    )
  },
)
