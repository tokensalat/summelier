import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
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

/** The exact rational n / d, rounded half up to RESULT_DIGITS significant digits, as a decimal value. */
const expectedNumeric = (numerator: bigint, denominator: bigint) => {
  if (numerator === 0n) return bignumber(0)
  const magnitude = bignumber(roundedQuotient(abs(numerator), abs(denominator)))
  return numerator < 0n !== denominator < 0n ? magnitude.neg() : magnitude
}

const abs = (value: bigint): bigint => (value < 0n ? -value : value)

/** A fraction as the calculator reads it, with its sign on the numerator. */
interface Ratio {
  readonly numerator: bigint
  readonly denominator: bigint
}

const ratioText = ({ numerator, denominator }: Ratio): string => `(${numerator})/(${denominator})`

// a numerator and a denominator whose quotient stays within a range where every digit is typed
const numerator = fc.integer({ min: -(10 ** 9), max: 10 ** 9 }).map((value) => BigInt(value))
const denominator = fc.integer({ min: 1, max: 10 ** 5 }).map((value) => BigInt(value))
const ratio = fc.record({ numerator, denominator })

test('a quotient rounds to 14 digits from its exact value, not from its double', () => {
  assert.equal(calculate('371989872616/634', {}).numeric, '586734814.85174')
})

test('a definition of a quotient rounds to 14 digits from its exact value', () => {
  assert.equal(calculate('x = 371989872616/634', {}).numeric, '586734814.85174')
})

test('a sum with a fraction rounds to 14 digits from its exact value', () => {
  assert.equal(calculate('371989872616/634 + 1/2', {}).numeric, '586734815.35174')
})

test('rounding a quotient to 14 digits leaves its symbolic fraction as it is', () => {
  assert.equal(calculate('371989872616/634', {}).symbolic, '185994936308/317')
})

test('a quotient that already shows its 14 digits keeps its numeric text', () => {
  assert.equal(calculate('1/3', {}).numeric, '0.33333333333333')
})

test('a numeric quotient matches the exact value rounded half up to 14 digits', () => {
  fc.assert(
    fc.property(ratio, (value) => {
      const shown = calculate(ratioText(value), {}).numeric
      const expected = expectedNumeric(value.numerator, value.denominator)
      assert.ok(bignumber(shown).eq(expected), `${ratioText(value)}: ${shown} vs ${expected}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a sum of two quotients matches the exact sum rounded half up to 14 digits', () => {
  fc.assert(
    fc.property(ratio, ratio, (first, second) => {
      const sum = {
        numerator: first.numerator * second.denominator + second.numerator * first.denominator,
        denominator: first.denominator * second.denominator,
      }
      const text = `${ratioText(first)} + ${ratioText(second)}`
      const shown = calculate(text, {}).numeric
      assert.ok(bignumber(shown).eq(expectedNumeric(sum.numerator, sum.denominator)), text)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a product of two quotients matches the exact product rounded half up to 14 digits', () => {
  fc.assert(
    fc.property(ratio, ratio, (first, second) => {
      const product = {
        numerator: first.numerator * second.numerator,
        denominator: first.denominator * second.denominator,
      }
      const text = `${ratioText(first)} * ${ratioText(second)}`
      const shown = calculate(text, {}).numeric
      assert.ok(bignumber(shown).eq(expectedNumeric(product.numerator, product.denominator)), text)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
