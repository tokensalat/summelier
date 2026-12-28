import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261230)
const RUNS = propertyRuns(150)
const RELATIVE_TOLERANCE = 1e-11

interface Complex {
  readonly re: number
  readonly im: number
}

// the real and imaginary parts of a shown number; a real number has no imaginary part
const partsOf = (text: string): Complex | undefined => {
  let value: unknown
  try {
    value = evaluate(text, {})
  } catch {
    return undefined
  }
  if (typeof value === 'number') return { re: value, im: 0 }
  if (value === null || typeof value !== 'object' || !('re' in value) || !('im' in value))
    return undefined
  const { re, im } = value as { re: unknown; im: unknown }
  return typeof re === 'number' && typeof im === 'number' ? { re, im } : undefined
}

const close = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))

const sameComplex = (a: Complex, b: Complex) => close(a.re, b.re) && close(a.im, b.im)

const part = fc.integer({ min: -9, max: 9 })
// a complex number with a signed imaginary part, written as the calculator reads it
const literal = fc.tuple(part, part).map(([re, im]) => ({
  text: `(${re} + (${im})*i)`,
  value: { re, im },
}))

const product = (a: Complex, b: Complex): Complex => ({
  re: a.re * b.re - a.im * b.im,
  im: a.re * b.im + a.im * b.re,
})

test('a product of two complex numbers has the value of the product', async () => {
  await fc.assert(
    fc.asyncProperty(literal, literal, async (a, b) => {
      const { numeric } = await calculate(`${a.text}*${b.text}`, {})
      const shown = partsOf(numeric)
      assert.ok(shown !== undefined, numeric)
      assert.ok(sameComplex(shown, product(a.value, b.value)), `${a.text}*${b.text} -> ${numeric}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a quotient of complex numbers multiplies back to the dividend', async () => {
  await fc.assert(
    fc.asyncProperty(literal, literal, async (a, b) => {
      fc.pre(b.value.re !== 0 || b.value.im !== 0)
      const { numeric } = await calculate(`${a.text}/${b.text}`, {})
      const quotient = partsOf(numeric)
      assert.ok(quotient !== undefined, numeric)
      assert.ok(
        sameComplex(product(quotient, b.value), a.value),
        `${a.text}/${b.text} -> ${numeric}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the symbolic and numeric results of a complex product have the same value', async () => {
  await fc.assert(
    fc.asyncProperty(literal, literal, async (a, b) => {
      const { symbolic, numeric } = await calculate(`${a.text}*${b.text}`, {})
      const fromSymbolic = partsOf(symbolic)
      const fromNumeric = partsOf(numeric)
      assert.ok(fromSymbolic !== undefined && fromNumeric !== undefined, `${symbolic} / ${numeric}`)
      assert.ok(sameComplex(fromSymbolic, fromNumeric), `${symbolic} vs ${numeric}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the numeric text of a complex result reads back to the same complex number', async () => {
  await fc.assert(
    fc.asyncProperty(literal, literal, async (a, b) => {
      const { numeric } = await calculate(`${a.text}+${b.text}`, {})
      const value = partsOf(numeric)
      assert.ok(value !== undefined, numeric)
      const back = partsOf((await calculate(numeric, {})).numeric)
      assert.ok(
        back !== undefined && sameComplex(back, value),
        `${numeric} -> ${back?.re}, ${back?.im}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('re, im, conj and abs of a complex number have their defined values', async () => {
  await fc.assert(
    fc.asyncProperty(literal, async (z) => {
      const { re, im } = z.value
      assert.equal(partsOf((await calculate(`re${z.text}`, {})).numeric)?.re, re, `re ${z.text}`)
      assert.equal(partsOf((await calculate(`im${z.text}`, {})).numeric)?.re, im, `im ${z.text}`)
      assert.ok(
        sameComplex(
          partsOf((await calculate(`conj${z.text}`, {})).numeric) ?? { re: NaN, im: NaN },
          {
            re,
            im: -im,
          },
        ),
        `conj ${z.text}`,
      )
      const modulus = partsOf((await calculate(`abs${z.text}`, {})).numeric)?.re ?? NaN
      assert.ok(close(modulus, Math.hypot(re, im)), `abs ${z.text}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a square root of a negative whole number is i times the root of its size, and squares back to it
test('the square root of a negative whole number squares back to it', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 99 }), async (n) => {
      const root = (await calculate(`sqrt(-${n})`, {})).numeric
      const squared = (await calculate(`sqrt(-${n})*sqrt(-${n})`, {})).numeric
      assert.ok(
        partsOf(squared) !== undefined &&
          sameComplex(partsOf(squared) as Complex, { re: -n, im: 0 }),
        `${root}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
