import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import type { BigNumber } from 'mathjs'
import { bignumber } from '../src/math.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261228)
const RUNS = propertyRuns(150)

const RESULT_DIGITS = 14

/** Whether the number `numerator / denominator` is at least 10^exponent, with both sides kept exact. */
const reachesPowerOfTen = (numerator: bigint, denominator: bigint, exponent: number): boolean => {
  const scaledNumerator = exponent < 0 ? numerator * 10n ** BigInt(-exponent) : numerator
  const scaledDenominator = exponent > 0 ? denominator * 10n ** BigInt(exponent) : denominator
  return scaledNumerator >= scaledDenominator
}

/**
 * The positive quotient n / d rounded half up to RESULT_DIGITS significant digits, from its exact digits.
 * Ties round away from zero, as the calculator's decimal arithmetic rounds them.
 */
const roundedQuotient = (numerator: bigint, denominator: bigint): string => {
  let exponent = numerator.toString().length - denominator.toString().length
  while (!reachesPowerOfTen(numerator, denominator, exponent)) exponent--
  while (reachesPowerOfTen(numerator, denominator, exponent + 1)) exponent++
  const shift = RESULT_DIGITS - 1 - exponent
  const scaledNumerator = shift >= 0 ? numerator * 10n ** BigInt(shift) : numerator
  const scaledDenominator = shift >= 0 ? denominator : denominator * 10n ** BigInt(-shift)
  const whole = scaledNumerator / scaledDenominator
  const remainder = scaledNumerator % scaledDenominator
  const digits = 2n * remainder >= scaledDenominator ? whole + 1n : whole
  return `${digits}e${exponent - (RESULT_DIGITS - 1)}`
}

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER)

const abs = (value: bigint): bigint => (value < 0n ? -value : value)

/**
 * The exact rational n / d as the calculator's numeric text reads it: a whole number within 2^53 in full, and any other
 * value rounded half up to RESULT_DIGITS significant digits.
 */
const expectedNumeric = (numerator: bigint, denominator: bigint) => {
  if (numerator === 0n) return bignumber(0)
  const magnitudeNumerator = abs(numerator)
  const magnitudeDenominator = abs(denominator)
  const whole = magnitudeNumerator % magnitudeDenominator === 0n
  const magnitude =
    whole && magnitudeNumerator / magnitudeDenominator <= MAX_SAFE
      ? bignumber((magnitudeNumerator / magnitudeDenominator).toString())
      : bignumber(roundedQuotient(magnitudeNumerator, magnitudeDenominator))
  return numerator < 0n !== denominator < 0n ? magnitude.neg() : magnitude
}

/** A fraction as the calculator reads it, with its sign on the numerator. */
interface Ratio {
  readonly numerator: bigint
  readonly denominator: bigint
}

/**
 * Whether numeric text is the expected value. A whole text keeps master's double-rounded digits, which may drop a
 * fraction of under one unit, as 4600080604705.05 shows as 4600080604705; any other text must be the value exactly.
 */
const assertNumeric = (shown: string, expected: BigNumber, text: string): void => {
  const keepsWhole = /^-?\d+$/.test(shown) && expected.minus(shown).abs().lt(1)
  assert.ok(bignumber(shown).eq(expected) || keepsWhole, `${text}: ${shown} vs ${expected}`)
}

const ratioText = ({ numerator, denominator }: Ratio): string => `(${numerator})/(${denominator})`

// a numerator and a denominator whose quotient stays within a range where every digit is typed
const numerator = fc.integer({ min: -(10 ** 9), max: 10 ** 9 }).map((value) => BigInt(value))
const denominator = fc.integer({ min: 1, max: 10 ** 5 }).map((value) => BigInt(value))
const ratio = fc.record({ numerator, denominator })
// a product of two such ratios stays within 2^53, so every result is a value a double can hold
const smallNumerator = fc.integer({ min: -(10 ** 7), max: 10 ** 7 }).map((value) => BigInt(value))
const smallRatio = fc.record({ numerator: smallNumerator, denominator })

test('a quotient rounds to 14 digits from its exact value, not from its double', async () => {
  assert.equal((await calculate('371989872616/634', {})).numeric, '586734814.85174')
})

test('a definition of a quotient rounds to 14 digits from its exact value', async () => {
  assert.equal((await calculate('x = 371989872616/634', {})).numeric, '586734814.85174')
})

test('a sum with a fraction rounds to 14 digits from its exact value', async () => {
  assert.equal((await calculate('371989872616/634 + 1/2', {})).numeric, '586734815.35174')
})

test('rounding a quotient to 14 digits leaves its symbolic fraction as it is', async () => {
  assert.equal((await calculate('371989872616/634', {})).symbolic, '185994936308/317')
})

test('a quotient that already shows its 14 digits keeps its numeric text', async () => {
  assert.equal((await calculate('1/3', {})).numeric, '0.33333333333333')
})

test('a numeric quotient matches the exact value rounded half up to 14 digits', async () => {
  await fc.assert(
    fc.asyncProperty(ratio, async (value) => {
      const shown = (await calculate(ratioText(value), {})).numeric
      const expected = expectedNumeric(value.numerator, value.denominator)
      assertNumeric(shown, expected, ratioText(value))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a sum of two quotients matches the exact sum rounded half up to 14 digits', async () => {
  await fc.assert(
    fc.asyncProperty(ratio, ratio, async (first, second) => {
      const sum = {
        numerator: first.numerator * second.denominator + second.numerator * first.denominator,
        denominator: first.denominator * second.denominator,
      }
      const text = `${ratioText(first)} + ${ratioText(second)}`
      const shown = (await calculate(text, {})).numeric
      assertNumeric(shown, expectedNumeric(sum.numerator, sum.denominator), text)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a product of two quotients matches the exact product rounded half up to 14 digits', async () => {
  await fc.assert(
    fc.asyncProperty(smallRatio, smallRatio, async (first, second) => {
      const product = {
        numerator: first.numerator * second.numerator,
        denominator: first.denominator * second.denominator,
      }
      const text = `${ratioText(first)} * ${ratioText(second)}`
      const shown = (await calculate(text, {})).numeric
      assertNumeric(shown, expectedNumeric(product.numerator, product.denominator), text)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a quotient that is whole and within 2^53 shows all its digits', async () => {
  assert.equal((await calculate('(186391)/(1) * (-536518121)/(1)', {})).numeric, '-100002149091311')
})

test('a sum with a decimal part keeps its whole numeric text when the double is whole', async () => {
  assert.equal((await calculate('5e15+1234.1', {})).numeric, '5000000000001234')
  assert.equal((await calculate('860000000002194+0.01', {})).numeric, '860000000002194')
  assert.equal((await calculate('5000000000000001+0.1', {})).numeric, '5000000000000001')
})

test('a difference that is whole in its numeric text stays 0, as its symbolic does', async () => {
  assert.equal((await calculate('2-1.9999999999999999', {})).numeric, '0')
})

test('a fraction call keeps its fraction numeric text', async () => {
  assert.equal((await calculate('fraction(1,3)', {})).numeric, '1/3')
  assert.equal((await calculate('fraction(2,3)', {})).numeric, '2/3')
  assert.equal((await calculate('fraction(1,3)+1', {})).numeric, '4/3')
  assert.equal((await calculate('x = fraction(1,3)', {})).numeric, '1/3')
})

test('a whole sum with a tenth past 2^52 keeps its whole numeric text', async () => {
  const whole = fc.integer({ min: 2 ** 52, max: Number.MAX_SAFE_INTEGER - 1 })
  const tenth = fc.integer({ min: 1, max: 9 })
  await fc.assert(
    fc.asyncProperty(whole, tenth, async (value, digit) => {
      const shown = (await calculate(`${value} + 0.${digit}`, {})).numeric
      assert.ok(/^\d+$/.test(shown), `${value} + 0.${digit}: ${shown}`)
      assert.ok(Math.abs(Number(shown) - (value + digit / 10)) < 1, shown)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a fraction that does not end keeps its fraction or repeating numeric text', async () => {
  const thirdsAndUp = fc.constantFrom(3, 7, 9, 11, 13, 21, 33, 99)
  await fc.assert(
    fc.asyncProperty(thirdsAndUp, async (divisor) => {
      const text = `fraction(1, ${divisor})`
      const shown = (await calculate(text, {})).numeric
      assert.ok(shown.includes('/') || shown.includes('('), `${text}: ${shown}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
