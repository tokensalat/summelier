import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same operands
const SEED = 20261235
const RUNS = 120
const RELATIVE_TOLERANCE = 1e-12
const NO_VARS = {}

const numericOf = (input: string) => calculate(input, NO_VARS).numeric

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))

const small = fc.integer({ min: 1, max: 20 })
const exponent = fc.integer({ min: 1, max: 6 })

test('a minus before a power is outside it: -a^n is -(a^n)', () => {
  fc.assert(
    fc.property(small, exponent, (a, n) => {
      assert.equal(Number(numericOf(`-${a}^${n}`)), -(a ** n), `-${a}^${n}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a power of a power associates to the right: a^b^c is a^(b^c)', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 2, max: 5 }),
      fc.integer({ min: 1, max: 3 }),
      fc.integer({ min: 1, max: 3 }),
      (a, b, c) => {
        assert.ok(agrees(Number(numericOf(`${a}^${b}^${c}`)), a ** (b ** c)), `${a}^${b}^${c}`)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a power with a negative exponent is the reciprocal of the power', () => {
  fc.assert(
    fc.property(small, exponent, (a, n) => {
      assert.ok(agrees(Number(numericOf(`${a}^-${n}`)), a ** -n), `${a}^-${n}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a percent of a whole number is that number over 100', () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 1000 }), (x) => {
      assert.ok(agrees(Number(numericOf(`${x}%`)), x / 100), `${x}%`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a bracketed power followed by a percent is that power over 100', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 20 }), (n) => {
      assert.ok(agrees(Number(numericOf(`(2^${n})%`)), 2 ** n / 100), `(2^${n})%`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a percent after an exponent is a percent of the exponent: 2^n% is 2^(n/100)', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 20 }), (n) => {
      assert.ok(agrees(Number(numericOf(`2^${n}%`)), 2 ** (n / 100)), `2^${n}%`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a modulo after an exponent is still a modulo: 2^n % 3 is 2^n mod 3', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 20 }), (n) => {
      assert.ok(agrees(Number(numericOf(`2^${n} % 3`)), 2 ** n % 3), `2^${n} % 3`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
