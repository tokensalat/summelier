import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same arguments
const SEED = propertySeed(20261230)
const RUNS = propertyRuns(120)
const RELATIVE_TOLERANCE = 1e-12
const NO_VARS = {}

const numericOf = async (input: string, angle: 'rad' | 'deg' = 'rad') =>
  (await calculate(input, NO_VARS, false, angle)).numeric
const symbolicOf = async (input: string, angle: 'rad' | 'deg' = 'rad') =>
  (await calculate(input, NO_VARS, false, angle)).symbolic

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))

// a whole number below 2^53 is exact as a double, so its sine is the one the double gives
const wholeArgument = fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER })
// thousandths of a radian within a few turns, where the numbers stay short
const decimalArgument = fc
  .integer({ min: -3000, max: 3000 })
  .map((thousandths) => thousandths / 1000)

test('the sine and cosine of a whole number below 2^53 are the values the double gives', async () => {
  await fc.assert(
    fc.asyncProperty(wholeArgument, async (k) => {
      assert.ok(agrees(Number(await numericOf(`sin(${k})`)), Math.sin(k)), `sin(${k})`)
      assert.ok(agrees(Number(await numericOf(`cos(${k})`)), Math.cos(k)), `cos(${k})`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('sin squared plus cos squared is 1 for a decimal argument', async () => {
  await fc.assert(
    fc.asyncProperty(decimalArgument, async (x) => {
      const identity = Number(await numericOf(`sin(${x})^2 + cos(${x})^2`))
      assert.ok(agrees(identity, 1), `${x} gives ${identity}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the hyperbolic sine of an inverse hyperbolic sine gives back a decimal argument', async () => {
  await fc.assert(
    fc.asyncProperty(decimalArgument, async (x) => {
      assert.ok(agrees(Number(await numericOf(`sinh(asinh(${x}))`)), x), `${x}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'a sine of 1e25 has the same value symbolically and numerically',
  {
    todo: 'the numeric path takes the nearest double to 1e25, so its sine is off; the symbolic value is right',
  },
  async () => {
    // sin(10^25) is -0.74478984874482978551...
    assert.ok(agrees(Number(await numericOf('sin(1e25)')), -0.7447898487448298))
  },
)

test(
  'the tangent of a right angle has no finite value, as its symbolic ComplexInfinity says',
  {
    todo: 'the numeric text shows 1.6331239353195e+16 for the pole at pi/2',
  },
  async () => {
    const value = await numericOf('tan(pi/2)')
    assert.ok(value === '' || !Number.isFinite(Number(value)), value)
  },
)

test('a sine of a cosine is computed, not an internal error', async () => {
  assert.ok(agrees(Number(await numericOf('sin(cos(2))')), Math.sin(Math.cos(2))))
})

test(
  'an inverse cosine of 2 in degree mode shows no internal function name',
  {
    todo: 'degree mode symbolic leaks the internal acos_rad name',
  },
  async () => {
    assert.ok(!(await symbolicOf('acos(2)', 'deg')).includes('_rad'))
  },
)
