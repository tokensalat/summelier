import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'

// one fixed seed, so every run generates the same angles
const SEED = propertySeed(20261229)
const RUNS = propertyRuns(150)
const RELATIVE_TOLERANCE = 1e-11
// a value near zero is compared to this absolute size, since a sine of 180 degrees is not exactly 0
const ABSOLUTE_FLOOR = 1e-12
const DEGREES = Math.PI / 180

const valueOf = (text: string): number => {
  const value: unknown = evaluate(text, {})
  assert.ok(typeof value === 'number' && Number.isFinite(value), `not a number: ${text}`)
  return value
}

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.abs(expected) + ABSOLUTE_FLOOR

const degreeMode = async (input: string) => (await calculate(input, {}, false, 'deg')).numeric
const radianMode = async (input: string) => (await calculate(input, {}, false, 'rad')).numeric

const angle = fc.integer({ min: -720, max: 720 })
const TRIG = [
  { name: 'sin', at: Math.sin },
  { name: 'cos', at: Math.cos },
  { name: 'tan', at: Math.tan },
] as const
const trig = fc.constantFrom(...TRIG)

// the tangent is undefined at odd multiples of 90 degrees, so those are left out
const defined = (name: string, degrees: number) =>
  name !== 'tan' || ((degrees % 180) + 180) % 180 !== 90

test('a trigonometric function of a whole number of degrees is its value in radians', async () => {
  await fc.assert(
    fc.asyncProperty(angle, trig, async (degrees, { name, at }) => {
      fc.pre(defined(name, degrees))
      const shown = valueOf(await degreeMode(`${name}(${degrees})`))
      assert.ok(agrees(shown, at(degrees * DEGREES)), `${name}(${degrees})`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('degree mode of a trigonometric call is radian mode of the same call written with deg', async () => {
  await fc.assert(
    fc.asyncProperty(angle, trig, async (degrees, { name }) => {
      fc.pre(defined(name, degrees))
      const inDegrees = valueOf(await degreeMode(`${name}(${degrees})`))
      const inRadians = valueOf(await radianMode(`${name}(${degrees} deg)`))
      assert.ok(agrees(inDegrees, inRadians), `${name}(${degrees})`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// inverse functions return degrees in degree mode, so the value shown is the radian value times 180/pi
const unitInterval = fc.integer({ min: -99, max: 99 }).map((hundredths) => hundredths / 100)
test('an inverse sine in degree mode is its radian value in degrees', async () => {
  await fc.assert(
    fc.asyncProperty(unitInterval, async (x) => {
      const shown = valueOf(await degreeMode(`asin(${x})`))
      assert.ok(agrees(shown, Math.asin(x) / DEGREES), `asin(${x})`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// sin x = c has the roots asin(c) and 180 - asin(c) in each turn, so the roots mod 360 are those two
const turned = (degrees: number) => ((degrees % 360) + 360) % 360
test('solve sin(x) = c in degree mode gives exactly the two roots of each turn', async () => {
  await fc.assert(
    fc.asyncProperty(unitInterval, async (c) => {
      fc.pre(Math.abs(c) < 0.99)
      const { roots } = await calculate(`solve(sin(x) = ${c}, x)`, {}, false, 'deg')
      const principal = Math.asin(c) / DEGREES
      const expected = [turned(principal), turned(180 - principal)].sort((a, b) => a - b)
      const actual = (roots ?? []).map(turned).sort((a, b) => a - b)
      assert.equal(actual.length, expected.length, `sin(x) = ${c}: ${roots}`)
      actual.forEach((root, i) =>
        assert.ok(Math.abs(root - expected[i]) < 1e-6, `sin(x) = ${c}: ${roots}`),
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// the integral of cos over degrees is (180/pi) sin, with the upper end in degrees
test('the integral of cos from 0 to a whole number of degrees is 180/pi times its sine', async () => {
  await fc.assert(
    fc.asyncProperty(angle, async (degrees) => {
      const shown = valueOf(await degreeMode(`integrate(cos(x), x, 0, ${degrees})`))
      assert.ok(agrees(shown, (180 / Math.PI) * Math.sin(degrees * DEGREES)), `to ${degrees}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the integral of sin from a to b in degrees is 180/pi times the difference of cosines', async () => {
  await fc.assert(
    fc.asyncProperty(angle, angle, async (a, b) => {
      const shown = valueOf(await degreeMode(`integrate(sin(x), x, ${a}, ${b})`))
      const expected = (180 / Math.PI) * (Math.cos(a * DEGREES) - Math.cos(b * DEGREES))
      assert.ok(agrees(shown, expected), `from ${a} to ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// the derivative of sin in degrees is (pi/180) cos of the angle in degrees; its shown text calls the radian cosine cos_rad
test('the derivative of sin in degree mode is pi/180 times the cosine of the angle in degrees', async () => {
  const { symbolic } = await calculate('diff(sin(x), x)', {}, false, 'deg')
  const radianText = symbolic.replaceAll('cos_rad(', 'cos(')
  fc.assert(
    fc.property(angle, (degrees) => {
      const shown: unknown = evaluate(radianText, { x: degrees })
      assert.ok(typeof shown === 'number', symbolic)
      assert.ok(agrees(shown, DEGREES * Math.cos(degrees * DEGREES)), `at ${degrees}: ${symbolic}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
