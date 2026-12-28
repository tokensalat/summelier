import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261225)

const integer = fc.integer({ min: -50, max: 50 })
const nonzero = fc.integer({ min: -20, max: 20 }).filter((n) => n !== 0)

/** A real number, as text such as 1/8 or 0.125, read as a number; NaN for other text. */
const asNumber = (text: string): number => {
  const fraction = /^(-?\d+)\/(\d+)$/.exec(text)
  return fraction ? Number(fraction[1]) / Number(fraction[2]) : Number(text)
}

/**
 * A real number compares to 12 significant digits: an exact fraction shows every digit of a large whole
 * number, where the slash form shows a float. Text that is not a real number, such as a complex value, compares as it is.
 */
const shownNumber = (text: string): string =>
  text === '' || Number.isNaN(asNumber(text)) ? text : asNumber(text).toPrecision(12)

/** What a calculation shows, or the message it fails with, so two inputs compare as one value. */
async function outcomeOf(input: string, store: boolean) {
  try {
    const result = await calculate(input, {}, store)
    return {
      symbolic: result.symbolic,
      numeric: shownNumber(result.numeric),
      define: result.define ?? null,
    }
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
  (value) => `(-8)^(${value})`,
]

test('each template gives the same outcome with fraction(a,b) as with ((a)/(b))', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(...TEMPLATES),
      integer,
      nonzero,
      integer,
      fc.boolean(),
      async (template, a, b, c, store) => {
        const viaFraction = template(`fraction(${a},${b})`, c)
        const viaDivision = template(`((${a})/(${b}))`, c)
        assert.deepEqual(await outcomeOf(viaFraction, store), await outcomeOf(viaDivision, store))
      },
    ),
    { seed: SEED, numRuns: propertyRuns(100) },
  )
})
