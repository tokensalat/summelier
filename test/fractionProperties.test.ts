import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same inputs
const SEED = 20261225

const integer = fc.integer({ min: -50, max: 50 })
const nonzero = fc.integer({ min: -20, max: 20 }).filter((n) => n !== 0)

/** What a calculation shows, or the message it fails with, so two inputs compare as one value. */
function outcomeOf(input: string, store: boolean) {
  try {
    const result = calculate(input, {}, store)
    return { symbolic: result.symbolic, numeric: result.numeric, define: result.define ?? null }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

// each template takes the fraction's text, wrapped in brackets so it groups as one operand
const TEMPLATES: readonly ((value: string, c: number) => string)[] = [
  (value, c) => `x+(${value})=${c}`,
  (value, c) => `sqrt(x)+(${value})=${c}`,
  (value, c) => `x^(${value})=${c}`,
  (value, c) => `1/(x+(${value}))=${c}`,
  (value) => `integrate(x*(${value}), x, 0, 1)`,
]

test('each template gives the same outcome with fraction(a,b) as with ((a)/(b))', () => {
  fc.assert(
    fc.property(
      fc.constantFrom(...TEMPLATES),
      integer,
      nonzero,
      integer,
      fc.boolean(),
      (template, a, b, c, store) => {
        const viaFraction = template(`fraction(${a},${b})`, c)
        const viaDivision = template(`((${a})/(${b}))`, c)
        assert.deepEqual(outcomeOf(viaFraction, store), outcomeOf(viaDivision, store))
      },
    ),
    { seed: SEED },
  )
})
