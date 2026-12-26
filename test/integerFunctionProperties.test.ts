import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same integers
const SEED = propertySeed(20261232)
const RUNS = propertyRuns(120)
const RELATIVE_TOLERANCE = 1e-12
const NO_VARS = {}

const numericOf = (input: string) => calculate(input, NO_VARS).numeric

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))

const greatestCommonDivisor = (a: number, b: number): number =>
  b === 0 ? a : greatestCommonDivisor(b, a % b)

const isPrimeByDivision = (n: number): boolean => {
  if (n < 2) return false
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false
  return true
}

const factorialOf = (n: number): number => (n <= 1 ? 1 : n * factorialOf(n - 1))

const integer = (min: number, max: number) => fc.integer({ min, max })

test('mod of a whole number by a positive whole number is in [0, divisor) and matches division', () => {
  fc.assert(
    fc.property(integer(-1000, 1000), integer(1, 50), (a, b) => {
      const expected = ((a % b) + b) % b
      assert.equal(Number(numericOf(`mod(${a}, ${b})`)), expected, `${a} mod ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('gcd of two whole numbers is the greatest common divisor', () => {
  fc.assert(
    fc.property(integer(0, 1_000_000), integer(0, 1_000_000), (a, b) => {
      assert.equal(Number(numericOf(`gcd(${a}, ${b})`)), greatestCommonDivisor(a, b), `${a}, ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('gcd times lcm is the product of two whole numbers', () => {
  fc.assert(
    fc.property(integer(1, 10_000), integer(1, 10_000), (a, b) => {
      const product = Number(numericOf(`gcd(${a}, ${b})`)) * Number(numericOf(`lcm(${a}, ${b})`))
      assert.ok(agrees(product, a * b), `${a}, ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('factorial of a whole number up to 18 is the product of the whole numbers up to it', () => {
  fc.assert(
    fc.property(integer(0, 18), (n) => {
      assert.ok(agrees(Number(numericOf(`factorial(${n})`)), factorialOf(n)), `${n}!`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('combinations of n taken k is the same as n taken n minus k', () => {
  fc.assert(
    fc.property(integer(0, 40), (n) => {
      const k = Math.floor(n / 3)
      assert.equal(numericOf(`combinations(${n}, ${k})`), numericOf(`combinations(${n}, ${n - k})`))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('permutations of n taken k are combinations times the factorial of k', () => {
  fc.assert(
    fc.property(integer(0, 12), (n) => {
      const k = Math.floor(n / 2)
      const permutations = Number(numericOf(`permutations(${n}, ${k})`))
      const combinations = Number(numericOf(`combinations(${n}, ${k})`))
      assert.ok(agrees(permutations, combinations * factorialOf(k)), `P(${n}, ${k})`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('isPrime agrees with trial division for a whole number up to 5000', () => {
  fc.assert(
    fc.property(integer(0, 5000), (n) => {
      assert.equal(numericOf(`isPrime(${n})`), String(isPrimeByDivision(n)), `${n}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'isPrime of a number that is not whole is not true',
  {
    todo: 'isPrime reads 2.5 as prime; a number with a fraction is not prime',
  },
  () => {
    assert.notEqual(numericOf('isPrime(2.5)'), 'true')
  },
)

test(
  'mod of a whole number past 2^53 keeps its last digit',
  {
    todo: 'a whole number past 2^53 is rounded to a double before mod, so 9007199254740993 becomes ...992',
  },
  () => {
    assert.equal(numericOf('9007199254740993 mod 2'), '1')
  },
)

test(
  'gcd of a whole number past 2^53 with 3 is 3',
  {
    todo: 'gcd reads 9007199254740993 rounded to a double, so its common factor 3 is lost',
  },
  () => {
    assert.equal(numericOf('gcd(9007199254740993, 3)'), '3')
  },
)

test(
  'a power of 10 mod 7 is 1, as 10 mod 7 is 3 and 3^6 is 1 mod 7',
  {
    todo: 'mod of an integer past 2^53 computes on doubles: 10^30 mod 7 shows 0',
  },
  () => {
    assert.equal(numericOf('10^30 mod 7'), '1')
  },
)

test(
  'combinations of 60 taken 30 mod 1000 is 424',
  {
    todo: 'combinations past 2^53 is a double before mod, so the last digits are wrong',
  },
  () => {
    assert.equal(numericOf('combinations(60, 30) mod 1000'), '424')
  },
)

test(
  'a percent sign after a whole number has no value, as its symbolic Indeterminate says',
  {
    todo: 'the numeric text shows 5 for 5 % 0, while the symbolic result is Indeterminate',
  },
  () => {
    const value = numericOf('5 % 0')
    assert.ok(value === '' || !Number.isFinite(Number(value)), value)
  },
)

test(
  'round to a negative number of places rounds to the tens, hundreds and so on',
  {
    todo: 'round with negative places shows no value',
  },
  () => {
    assert.equal(numericOf('round(12345, -2)'), '12300')
  },
)
