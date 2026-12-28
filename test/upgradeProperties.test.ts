import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'

const SEED = propertySeed(20261226)
// each run calls Compute Engine, so the nightly multiplier is capped
const RUNS = propertyRuns(40, process.env, 10)

const nonzero = fc
  .tuple(fc.constantFrom(-1, 1), fc.integer({ min: 1, max: 900 }))
  .map(([sign, n]) => (sign * n) / 100)

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b))

test('the parametric roots of x^2+a*x=0 are 0 and -a for any nonzero a', async () => {
  const { symbolic } = await calculate('solve(x^2 + a*x = 0, x)', {})
  const roots = symbolic
    .replace(/^x\s*(=|in)\s*/, '')
    .replace(/[{}]/g, '')
    .split(', ')
  fc.assert(
    fc.property(nonzero, (a) => {
      const values = roots.map((text) => evaluate(text, { a }) as number).sort((x, y) => x - y)
      const expected = [0, -a].sort((x, y) => x - y)
      assert.equal(values.length, 2, symbolic)
      assert.ok(
        values.every((value, i) => near(value, expected[i])),
        `${symbolic} at a = ${a} gives ${values}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the symbolic text of a log10 expression reads back with base 10', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 1, max: 9 }),
      fc.integer({ min: -9, max: 9 }),
      fc.double({ min: 0.001, max: 1000, noNaN: true }),
      async (scale, shift, x) => {
        const input = `${scale}*log10(x)+(${shift})`
        const { symbolic } = await calculate(input, {})
        const value = evaluate(symbolic, { x }) as number
        assert.ok(near(value, scale * Math.log10(x) + shift), `${input} -> ${symbolic} at ${x}`)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the antiderivative of 1/sqrt(x^2-1) differs from acosh(x) by a constant for x > 1', async () => {
  const { symbolic } = await calculate('integrate(1/sqrt(x^2-1), x)', {})
  const offset = (x: number) => (evaluate(symbolic, { x }) as number) - Math.acosh(x)
  fc.assert(
    fc.property(fc.double({ min: 1.001, max: 1000, noNaN: true }), (x) => {
      assert.ok(near(offset(x), offset(2)), `${symbolic} at ${x}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
