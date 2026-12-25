import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same inputs
const SEED = 20261225

const integer = fc.integer({ min: -50, max: 50 })
const nonzero = fc.integer({ min: -20, max: 20 }).filter((n) => n !== 0)

test('solving with fraction(a, b) gives the same result as solving with a/b', () => {
  fc.assert(
    fc.property(integer, nonzero, integer, (a, b, c) => {
      const viaFraction = calculate(`x+fraction(${a},${b})=${c}`, {})
      const viaDivision = calculate(`x+(${a})/(${b})=${c}`, {})
      assert.equal(viaFraction.symbolic, viaDivision.symbolic)
      assert.equal(viaFraction.numeric, viaDivision.numeric)
    }),
    { seed: SEED },
  )
})
