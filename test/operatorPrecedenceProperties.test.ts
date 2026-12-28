import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same operands
const SEED = propertySeed(20261235)
const RUNS = propertyRuns(120)
const RELATIVE_TOLERANCE = 1e-12
const NO_VARS = {}

const factorial = (k: number): number => (k <= 1 ? 1 : k * factorial(k - 1))

const numericOf = async (input: string) => (await calculate(input, NO_VARS)).numeric

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))

const small = fc.integer({ min: 1, max: 20 })
const exponent = fc.integer({ min: 1, max: 6 })

test('a minus before a power is outside it: -a^n is -(a^n)', async () => {
  await fc.assert(
    fc.asyncProperty(small, exponent, async (a, n) => {
      assert.equal(Number(await numericOf(`-${a}^${n}`)), -(a ** n), `-${a}^${n}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a power of a power associates to the right: a^b^c is a^(b^c)', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 2, max: 5 }),
      fc.integer({ min: 1, max: 3 }),
      fc.integer({ min: 1, max: 3 }),
      async (a, b, c) => {
        assert.ok(
          agrees(Number(await numericOf(`${a}^${b}^${c}`)), a ** (b ** c)),
          `${a}^${b}^${c}`,
        )
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a power with a negative exponent is the reciprocal of the power', async () => {
  await fc.assert(
    fc.asyncProperty(small, exponent, async (a, n) => {
      assert.ok(agrees(Number(await numericOf(`${a}^-${n}`)), a ** -n), `${a}^-${n}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a percent of a whole number is that number over 100', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 0, max: 1000 }), async (x) => {
      assert.ok(agrees(Number(await numericOf(`${x}%`)), x / 100), `${x}%`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a bracketed power followed by a percent is that power over 100', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 20 }), async (n) => {
      assert.ok(agrees(Number(await numericOf(`(2^${n})%`)), 2 ** n / 100), `(2^${n})%`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a percent after an exponent is a percent of the exponent: 2^n% is 2^(n/100)', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 20 }), async (n) => {
      assert.ok(agrees(Number(await numericOf(`2^${n}%`)), 2 ** (n / 100)), `2^${n}%`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a percent after any exponent atom binds to that atom', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 20 }), async (n) => {
      const small = ((n - 1) % 5) + 1
      const cases: readonly [string, number][] = [
        [`2^${n}.%`, 2 ** (n / 100)],
        [`2^(${n})%`, 2 ** (n / 100)],
        [`2^-${n}%`, 2 ** (-n / 100)],
        [`2^x%`, 2 ** (n / 100)],
        [`2^sqrt(${n * n})%`, 2 ** (n / 100)],
        [`2^${small}!%`, 2 ** (factorial(small) / 100)],
      ]
      for (const [input, expected] of cases) {
        const vars = { x: String(n) }
        assert.ok(agrees(Number((await calculate(input, vars)).numeric), expected), input)
      }
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a percent nested in the brackets of an exponent binds inside them', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 20 }), async (n) => {
      const vars = { x: String(n) }
      const cases: readonly [string, number][] = [
        [`2^(2^${n}%)%`, 2 ** (2 ** (n / 100) / 100)],
        [`2^(${n}%)%`, 2 ** (n / 100 / 100)],
        [`2^(${n}% of 50)%`, 2 ** (((n / 100) * 50) / 100)],
        [`2^(20% off ${n})%`, 2 ** (((1 - 0.2) * n) / 100)],
        [`2^sqrt(2^x%)%`, 2 ** (Math.sqrt(2 ** (n / 100)) / 100)],
        [`2^(x(x+1))%`, 2 ** ((n * (n + 1)) / 100)],
        [`2^sqrt(x(10))%`, 2 ** (Math.sqrt(n * 10) / 100)],
      ]
      for (const [input, expected] of cases) {
        assert.ok(agrees(Number((await calculate(input, vars)).numeric), expected), input)
      }
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a percent after a factorial or call written with spaces binds to that operand', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 20 }), async (n) => {
      const small = ((n - 1) % 5) + 1
      assert.ok(
        agrees(Number(await numericOf(`2^${small} !%`)), 2 ** (factorial(small) / 100)),
        `2^${small} !%`,
      )
      assert.ok(
        agrees(Number(await numericOf(`2^sqrt (${n * n})%`)), 2 ** (n / 100)),
        `2^sqrt (${n * n})%`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a modulo after an exponent atom is still a modulo: 2^x % 3 is 2^x mod 3', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 20 }), async (n) => {
      const vars = { x: String(n) }
      assert.ok(agrees(Number((await calculate(`2^x % 3`, vars)).numeric), 2 ** n % 3), `2^x % 3`)
      assert.ok(agrees(Number((await calculate(`2^(${n}) % 3`, NO_VARS)).numeric), 2 ** n % 3))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a modulo after an exponent is still a modulo: 2^n % 3 is 2^n mod 3', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 20 }), async (n) => {
      assert.ok(agrees(Number(await numericOf(`2^${n} % 3`)), 2 ** n % 3), `2^${n} % 3`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
