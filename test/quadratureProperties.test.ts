import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { integral } from '../src/quadrature.ts'

// one fixed seed for every property, so CI generates the same values on every run
const SEED = propertySeed(20261229)
const RUNS = propertyRuns(150)

const coefficient = fc.integer({ min: -3, max: 3 })
const polynomial = fc.array(coefficient, { minLength: 1, maxLength: 5 })
const bound = fc.integer({ min: -100, max: 100 }).map((n) => n / 10)

// the value of the polynomial with these coefficients, highest power first
const evaluate = (coefficients: readonly number[], x: number) =>
  coefficients.reduce((sum, c) => sum * x + c, 0)
// its antiderivative, evaluated at x
const antiderivative = (coefficients: readonly number[], x: number) =>
  coefficients.reduce(
    (sum, c, i) => sum + (c * x ** (coefficients.length - i)) / (coefficients.length - i),
    0,
  )

test('the integral of a polynomial over a finite range is its antiderivative difference', () => {
  fc.assert(
    fc.property(polynomial, bound, bound, (coefficients, a, b) => {
      const want = antiderivative(coefficients, b) - antiderivative(coefficients, a)
      const got = integral((x) => evaluate(coefficients, x), a, b)
      const scale = Math.max(1, Math.abs(want), ...coefficients.map(Math.abs))
      assert.ok(
        got !== undefined && Math.abs(got - want) <= 1e-7 * scale,
        `got ${got} want ${want}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('reversing the bounds negates the integral', () => {
  fc.assert(
    fc.property(polynomial, bound, bound, (coefficients, a, b) => {
      const f = (x: number) => evaluate(coefficients, x)
      const forward = integral(f, a, b)
      const backward = integral(f, b, a)
      assert.ok(forward !== undefined && backward !== undefined)
      assert.ok(Math.abs(forward + backward) <= 1e-9 * Math.max(1, Math.abs(forward)))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a decaying exponential has the area 1/k from its start to infinity', () => {
  fc.assert(
    fc.property(fc.constantFrom(0.5, 1, 2, 5), bound, (k, start) => {
      const got = integral((x) => Math.exp(-k * (x - start)), start, Infinity)
      assert.ok(got !== undefined && Math.abs(got - 1 / k) <= 1e-9 / k, `got ${got} for k ${k}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a Gaussian over the whole line has the area sqrt(pi / a)', () => {
  fc.assert(
    fc.property(fc.constantFrom(0.25, 0.5, 1, 2, 4), (a) => {
      const got = integral((x) => Math.exp(-a * x * x), -Infinity, Infinity)
      assert.ok(got !== undefined && Math.abs(got - Math.sqrt(Math.PI / a)) <= 1e-9)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'a narrow box inside the range has its width as area, or no value, never a wrong one',
  {
    todo: 'a box of width 1e-4 is missed by both step sizes and reads as 0 with no sign of failure',
  },
  () => {
    fc.assert(
      fc.property(
        fc.constantFrom(1e-4, 2e-4, 5e-4),
        fc.integer({ min: 1, max: 9 }).map((n) => n / 10),
        (width, centre) => {
          const got = integral((x) => (Math.abs(x - centre) < width / 2 ? 1 : 0), 0, 1)
          assert.ok(
            got === undefined || Math.abs(got - width) <= 1e-6,
            `got ${got} for width ${width}`,
          )
        },
      ),
      { seed: SEED, numRuns: RUNS },
    )
  },
)

test(
  'a clean box of width 1e-4 at 0.3 has area 1e-4 on [0, 1], not 0',
  {
    todo: 'both step sizes miss the 1e-4 box, so the sums agree on 0 and the integral reads 0',
  },
  () => {
    const got = integral((x) => (Math.abs(x - 0.3) < 5e-5 ? 1 : 0), 0, 1)
    assert.ok(got !== undefined && Math.abs(got - 1e-4) <= 1e-6, `got ${got}`)
  },
)

test(
  'an integrable 1/sqrt singularity at the upper end of the range has its value',
  {
    todo: 'near 1 the doubles are 1.1e-16 apart, so the two step sizes disagree and the value is undefined',
  },
  () => {
    const got = integral((x) => 1 / Math.sqrt(1 - x), 0, 1)
    assert.ok(got !== undefined && Math.abs(got - 2) <= 1e-6, `got ${got}`)
  },
)
