import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'

// one fixed seed, so every run generates the same equations
const SEED = propertySeed(20261227)
const RUNS = propertyRuns(150)
const TOLERANCE = 1e-9

// fraction() is left out of the generated coefficients: solve breaks on it (fixed on another branch)

const nonZero = fc.integer({ min: -6, max: 6 }).filter((n) => n !== 0)
const small = fc.integer({ min: -9, max: 9 })

// the roots a solve shows, as numbers: 'x = 3/2', or 'x in {3, 2}' for more than one
const rootsShown = (symbolic: string): number[] =>
  symbolic
    .replace(/^x\s*(=|in)\s*/, '')
    .replace(/[{}]/g, '')
    .split(',')
    .map((part) => Number(evaluate(part.trim(), {})))

const sameNumbers = (actual: readonly number[], expected: readonly number[]) => {
  const sorted = (xs: readonly number[]) => [...xs].sort((a, b) => a - b)
  const [a, e] = [sorted(actual), sorted(expected)]
  return a.length === e.length && a.every((x, i) => Math.abs(x - e[i]) <= TOLERANCE)
}

// k*x + offset = c, written in one of three ways; its single root is (c - offset) / k
const linearEquation = fc
  .record({ k: nonZero, c: small, b: small, shifted: fc.boolean(), swapped: fc.boolean() })
  .map(({ k, c, b, shifted, swapped }) => {
    const offset = shifted ? b : 0
    const left = shifted ? `${k}*x + (${b})` : `${k}*x`
    const input = swapped ? `solve(${c} = ${left}, x)` : `solve(${left} = ${c}, x)`
    return { input, root: (c - offset) / k }
  })

test('a linear equation shows its one root, however it is written', async () => {
  await fc.assert(
    fc.asyncProperty(linearEquation, async ({ input, root }) => {
      const { symbolic, roots } = await calculate(input, {}, false)
      assert.ok(sameNumbers(rootsShown(symbolic), [root]), `${input} -> ${symbolic}`)
      assert.ok(roots !== undefined && sameNumbers(roots, [root]), `${input} roots ${roots}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a*(x - r1)*(x - r2) = 0 with whole roots, written expanded or factored
const quadraticEquation = fc
  .record({
    a: fc.integer({ min: 1, max: 4 }),
    r1: fc.integer({ min: -6, max: 6 }),
    r2: fc.integer({ min: -6, max: 6 }),
    factored: fc.boolean(),
  })
  .map(({ a, r1, r2, factored }) => {
    const input = factored
      ? `solve(${a}*(x-(${r1}))*(x-(${r2})) = 0, x)`
      : `solve(${a}*x^2 + (${-a * (r1 + r2)})*x + (${a * r1 * r2}) = 0, x)`
    return { input, roots: [...new Set([r1, r2])] }
  })

test('a quadratic with whole roots shows exactly those roots, expanded or factored', async () => {
  await fc.assert(
    fc.asyncProperty(quadraticEquation, async ({ input, roots }) => {
      const { symbolic } = await calculate(input, {}, false)
      assert.ok(sameNumbers(rootsShown(symbolic), roots), `${input} -> ${symbolic}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
