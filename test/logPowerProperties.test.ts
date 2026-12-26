import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same inputs
const SEED = 20261231
const RUNS = 120
const RELATIVE_TOLERANCE = 1e-12
const NO_VARS = {}

const numericOf = (input: string) => calculate(input, NO_VARS).numeric

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))

// positive decimals with up to three places, from 0.001 to 1000
const positive = fc.integer({ min: 1, max: 1_000_000 }).map((milli) => milli / 1000)
const base = fc.integer({ min: 2, max: 10 })
const whole = fc.integer({ min: 1, max: 100 })

test('the natural log of a positive decimal is the value Math.log gives', () => {
  fc.assert(
    fc.property(positive, (x) => {
      assert.ok(agrees(Number(numericOf(`log(${x})`)), Math.log(x)), `${x}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a logarithm in base b is the natural log divided by the natural log of b', () => {
  fc.assert(
    fc.property(positive, base, (x, b) => {
      const inBase = Number(numericOf(`log(${x}, ${b})`))
      assert.ok(agrees(inBase, Math.log(x) / Math.log(b)), `${x} in base ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a whole power of a whole number has the exact power as its root back', () => {
  fc.assert(
    fc.property(whole, fc.integer({ min: 2, max: 5 }), (k, n) => {
      const power = k ** n
      assert.ok(agrees(Number(numericOf(`(${power})^(1/${n})`)), k), `${power}^(1/${n})`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the real cube root of a negative whole cube is the negated root', () => {
  fc.assert(
    fc.property(whole, (k) => {
      assert.equal(numericOf(`nthRoot(${-(k ** 3)}, 3)`), String(-k))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the principal cube root of -8 is 1 plus i times the square root of 3', () => {
  const [real, imaginary] = numericOf('(-8)^(1/3)').split(' + ')
  assert.ok(agrees(Number(real), 1), real)
  assert.ok(agrees(Number(imaginary.replace('i', '')), Math.sqrt(3)), imaginary)
})

test(
  'the natural log of 2 has its decimal value, as log(2) does',
  {
    todo: 'ln(x) has no numeric value, though log(x) is the same natural log',
  },
  () => {
    assert.ok(agrees(Number(numericOf('ln(2)')), Math.LN2))
  },
)

test(
  'the real root of -16 with an even index has the value 4i, as sqrt(-16) does',
  {
    todo: 'nthRoot of a negative with an even index shows no numeric value',
  },
  () => {
    assert.equal(numericOf('nthRoot(-16, 2)'), '4i')
  },
)
