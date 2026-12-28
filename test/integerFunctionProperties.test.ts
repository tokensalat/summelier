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

const numericOf = async (input: string) => (await calculate(input, NO_VARS)).numeric
const symbolicOf = async (input: string) => (await calculate(input, NO_VARS)).symbolic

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

test('mod of a whole number by a positive whole number is in [0, divisor) and matches division', async () => {
  await fc.assert(
    fc.asyncProperty(integer(-1000, 1000), integer(1, 50), async (a, b) => {
      const expected = ((a % b) + b) % b
      assert.equal(Number(await numericOf(`mod(${a}, ${b})`)), expected, `${a} mod ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('gcd of two whole numbers is the greatest common divisor', async () => {
  await fc.assert(
    fc.asyncProperty(integer(0, 1_000_000), integer(0, 1_000_000), async (a, b) => {
      assert.equal(
        Number(await numericOf(`gcd(${a}, ${b})`)),
        greatestCommonDivisor(a, b),
        `${a}, ${b}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('gcd times lcm is the product of two whole numbers', async () => {
  await fc.assert(
    fc.asyncProperty(integer(1, 10_000), integer(1, 10_000), async (a, b) => {
      const product =
        Number(await numericOf(`gcd(${a}, ${b})`)) * Number(await numericOf(`lcm(${a}, ${b})`))
      assert.ok(agrees(product, a * b), `${a}, ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('factorial of a whole number up to 18 is the product of the whole numbers up to it', async () => {
  await fc.assert(
    fc.asyncProperty(integer(0, 18), async (n) => {
      assert.ok(agrees(Number(await numericOf(`factorial(${n})`)), factorialOf(n)), `${n}!`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('combinations of n taken k is the same as n taken n minus k', async () => {
  await fc.assert(
    fc.asyncProperty(integer(0, 40), async (n) => {
      const k = Math.floor(n / 3)
      assert.equal(
        await numericOf(`combinations(${n}, ${k})`),
        await numericOf(`combinations(${n}, ${n - k})`),
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('permutations of n taken k are combinations times the factorial of k', async () => {
  await fc.assert(
    fc.asyncProperty(integer(0, 12), async (n) => {
      const k = Math.floor(n / 2)
      const permutations = Number(await numericOf(`permutations(${n}, ${k})`))
      const combinations = Number(await numericOf(`combinations(${n}, ${k})`))
      assert.ok(agrees(permutations, combinations * factorialOf(k)), `P(${n}, ${k})`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('isPrime agrees with trial division for a whole number up to 5000', async () => {
  await fc.assert(
    fc.asyncProperty(integer(0, 5000), async (n) => {
      assert.equal(await numericOf(`isPrime(${n})`), String(isPrimeByDivision(n)), `${n}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a whole number past 2^53, as its digits: a double cannot hold it, so only the exact path gets it right
const bigWhole = fc.bigInt({ min: 2n ** 53n, max: 10n ** 30n })
const divisorUpToBillion = fc.bigInt({ min: 1n, max: 10n ** 9n })

const bigGreatestCommonDivisor = (a: bigint, b: bigint): bigint =>
  b === 0n ? a : bigGreatestCommonDivisor(b, a % b)

const binomialOf = (n: number, k: number): bigint => {
  let value = 1n
  for (let i = 1; i <= k; i++) value = (value * BigInt(n - k + i)) / BigInt(i)
  return value
}

test('isPrime of a number with a fraction is false', async () => {
  await fc.assert(
    fc.asyncProperty(integer(0, 5000), async (n) => {
      assert.equal(await numericOf(`isPrime(${n}.5)`), 'false', `${n}.5`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('isPrime refuses a whole number past 2^53, rather than testing its rounded double', async () => {
  await assert.rejects(async () => await numericOf('isPrime(9007199254740993)'), /below 2\^53/)
})

test('mod of a whole number past 2^53 by a whole number is its exact remainder', async () => {
  await fc.assert(
    fc.asyncProperty(bigWhole, divisorUpToBillion, async (a, b) => {
      assert.equal(await numericOf(`${a} mod ${b}`), (a % b).toString(), `${a} mod ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('mod of a whole number past 2^53 keeps its last digit', async () => {
  assert.equal(await numericOf('9007199254740993 mod 2'), '1')
})

test('mod of a whole number past 2^53 by a negative whole number has the divisor sign', async () => {
  assert.equal(await numericOf('9007199254740993 mod -2'), '-1')
})

test('gcd of a whole number past 2^53 with 3 is 3', async () => {
  assert.equal(await numericOf('gcd(9007199254740993, 3)'), '3')
})

test('gcd of two whole numbers past 2^53 is their exact greatest common divisor', async () => {
  const sharedFactor = fc.bigInt({ min: 1n, max: 10n ** 12n })
  const cofactor = fc.bigInt({ min: 2n ** 53n, max: 2n ** 60n })
  await fc.assert(
    fc.asyncProperty(sharedFactor, cofactor, cofactor, async (g, x, y) => {
      const expected = bigGreatestCommonDivisor(g * x, g * y)
      assert.equal(
        await symbolicOf(`gcd(${g * x}, ${g * y})`),
        expected.toString(),
        `${g * x}, ${g * y}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('lcm of two whole numbers past 2^53 is their exact least common multiple', async () => {
  const factor = fc.bigInt({ min: 2n ** 53n, max: 2n ** 60n })
  await fc.assert(
    fc.asyncProperty(factor, factor, async (a, b) => {
      const expected = (a * b) / bigGreatestCommonDivisor(a, b)
      assert.equal(await symbolicOf(`lcm(${a}, ${b})`), expected.toString(), `${a}, ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a power of 10 mod 7 is 1, as 10 mod 7 is 3 and 3^6 is 1 mod 7', async () => {
  assert.equal(await numericOf('10^30 mod 7'), '1')
})

test('a power of 10 mod a whole number is its exact remainder', async () => {
  await fc.assert(
    fc.asyncProperty(integer(0, 60), divisorUpToBillion, async (exponent, divisor) => {
      const expected = 10n ** BigInt(exponent) % divisor
      assert.equal(await numericOf(`10^${exponent} mod ${divisor}`), expected.toString())
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('combinations of 60 taken 30 mod 1000 is 424', async () => {
  assert.equal(await numericOf('combinations(60, 30) mod 1000'), '424')
})

test('combinations of n taken k mod a whole number is its exact remainder', async () => {
  await fc.assert(
    fc.asyncProperty(integer(0, 200), divisorUpToBillion, async (n, divisor) => {
      const k = Math.floor(n / 2)
      const expected = binomialOf(n, k) % divisor
      assert.equal(await numericOf(`combinations(${n}, ${k}) mod ${divisor}`), expected.toString())
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'a percent sign after a whole number has no value, as its symbolic Indeterminate says',
  {
    todo: 'the numeric text shows 5 for 5 % 0, while the symbolic result is Indeterminate',
  },
  async () => {
    const value = await numericOf('5 % 0')
    assert.ok(value === '' || !Number.isFinite(Number(value)), value)
  },
)

test(
  'round to a negative number of places rounds to the tens, hundreds and so on',
  {
    todo: 'round with negative places shows no value',
  },
  async () => {
    assert.equal(await numericOf('round(12345, -2)'), '12300')
  },
)
