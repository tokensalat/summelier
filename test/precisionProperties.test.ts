import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { calculate } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'

// one fixed seed, so every run generates the same numbers
const SEED = 20261227
const RUNS = 150
const RELATIVE_TOLERANCE = 1e-12
const SAFE = Number.MAX_SAFE_INTEGER

const valueOf = (text: string): number | undefined => {
  try {
    const value: unknown = evaluate(text, {})
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
  } catch {
    return undefined
  }
}

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(Math.abs(expected), Number.MIN_VALUE)

// a whole number a double holds exactly: its digits are the digits it has
const safeWhole = fc.integer({ min: -SAFE, max: SAFE })

// a whole sum of two safe numbers is their exact sum, digit for digit, in the symbolic result
test('a sum of two whole numbers up to 2^53 - 1 is their exact sum, digit for digit', () => {
  fc.assert(
    fc.property(safeWhole, safeWhole, (a, b) => {
      const { symbolic } = calculate(`(${a}) + (${b})`, {})
      assert.equal(symbolic, (BigInt(a) + BigInt(b)).toString(), `(${a}) + (${b})`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// math.js compares numbers within a relative 1e-12, so whole numbers that differ by less than that compare equal;
// the generator keeps the two sides at most 10^9, where every distinct whole number differs by more than 1e-12 of itself
const smallWhole = fc.integer({ min: -(10 ** 9), max: 10 ** 9 })
test('two distinct whole numbers up to 10^9 are never equal', () => {
  fc.assert(
    fc.property(smallWhole, smallWhole, (a, b) => {
      fc.pre(a !== b)
      assert.equal(calculate(`${a} = ${b}`, {}).symbolic, 'false', `${a} = ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'two whole numbers past 2^53 with different digits are not equal',
  {
    todo: 'a whole number past 2^53 is held as a double, so 12345678901234567890 = 12345678901234567891 shows true',
  },
  () => {
    assert.equal(calculate('12345678901234567890 = 12345678901234567891', {}).symbolic, 'false')
  },
)

test(
  'a whole number past 2^53 keeps its digits in a sum',
  {
    todo: 'a whole literal past 2^53 is rounded to a double before the sum, so 9007199254740993 + 0 shows 9007199254740992',
  },
  () => {
    assert.equal(calculate('9007199254740993 + 0', {}).symbolic, '9007199254740993')
  },
)

test(
  'a difference of two whole numbers past 2^53 is their exact difference',
  {
    todo: 'the literals are doubles, so 1000000000000000000001 - 1000000000000000000000 shows 0, not 1',
  },
  () => {
    assert.equal(calculate('1000000000000000000001 - 1000000000000000000000', {}).symbolic, '1')
  },
)

test(
  'a symbolic result and its numeric value agree past 2^53',
  {
    todo: '(2^60 + 1) - 2^60 shows 1 symbolically but 0 numerically, because the numeric value is a double',
  },
  () => {
    const { symbolic, numeric } = calculate('(2^60+1)-2^60', {})
    assert.ok(
      agrees(valueOf(numeric) ?? NaN, valueOf(symbolic) ?? NaN),
      `${symbolic} vs ${numeric}`,
    )
  },
)

// a decimal is m * 10^e with m up to 9999; the exponent stays from 10^-12 to 10^12, where math.js
// equal is not yet fooled by its relative tolerance (see the todo below)
const decimal = fc.record({
  mantissa: fc.integer({ min: 1, max: 9999 }),
  exponent: fc.integer({ min: -12, max: 12 }),
})
const textOf = ({ mantissa, exponent }: { mantissa: number; exponent: number }) =>
  `${mantissa}e${exponent}`
// the exact rational value as a pair of integers, so equal decimals compare equal exactly
const exactOf = ({ mantissa, exponent }: { mantissa: number; exponent: number }) =>
  exponent >= 0
    ? [BigInt(mantissa) * 10n ** BigInt(exponent), 1n]
    : [BigInt(mantissa), 10n ** BigInt(-exponent)]
const sameValue = (
  a: { mantissa: number; exponent: number },
  b: { mantissa: number; exponent: number },
) => {
  const [an, ad] = exactOf(a)
  const [bn, bd] = exactOf(b)
  return an * bd === bn * ad
}

test('two decimals are equal exactly when they have the same value', () => {
  fc.assert(
    fc.property(decimal, decimal, (a, b) => {
      const expected = sameValue(a, b) ? 'true' : 'false'
      assert.equal(
        calculate(`${textOf(a)} = ${textOf(b)}`, {}).symbolic,
        expected,
        `${textOf(a)} = ${textOf(b)}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'two decimals far below 10^-12 that differ are not equal',
  {
    todo: 'the equality tolerance of math.js equal (1e-12) treats 1e-20 and 2e-20 as equal, so 1e-20 = 2e-20 shows true',
  },
  () => {
    assert.equal(calculate('1e-20 = 2e-20', {}).symbolic, 'false')
  },
)

test(
  'two whole numbers 10^15 apart by one are not equal',
  {
    todo: 'the equality tolerance of math.js equal (relative 1e-12) hides a gap of 1 in 10^15, so 1000000000000000 = 1000000000000001 shows true',
  },
  () => {
    assert.equal(calculate('1000000000000000 = 1000000000000001', {}).symbolic, 'false')
  },
)

test('a sum of two decimals has the value of the exact sum, symbolic and numeric', () => {
  fc.assert(
    fc.property(decimal, decimal, (a, b) => {
      const expected = Number(textOf(a)) + Number(textOf(b))
      const { symbolic, numeric } = calculate(`${textOf(a)} + ${textOf(b)}`, {})
      const shown = valueOf(symbolic)
      assert.ok(
        shown !== undefined && agrees(shown, expected),
        `${textOf(a)} + ${textOf(b)} -> ${symbolic}`,
      )
      const approx = valueOf(numeric)
      assert.ok(
        approx !== undefined && agrees(approx, expected),
        `${textOf(a)} + ${textOf(b)} -> ${numeric}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
