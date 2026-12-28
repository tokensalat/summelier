import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'

// one fixed seed, so every run generates the same polynomials
const SEED = propertySeed(20261229)
const RUNS = propertyRuns(120)
const RELATIVE_TOLERANCE = 1e-8
// points where the input and the rewritten form are compared, each with values for the parameters
const SAMPLES = [
  { x: 0.37, a: 0.7 },
  { x: -0.62, a: -1.9 },
  { x: 1.21, a: 2.2 },
  { x: 2.05, a: 0.5 },
]

const valueOf = (text: string, scope: Record<string, number>): number | undefined => {
  try {
    const value: unknown = evaluate(text, scope)
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
  } catch {
    return undefined
  }
}

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * (1 + Math.abs(expected))

// the rewritten form has the same value as the input at every sample
const sameValueEverywhere = (input: string, rewritten: string) =>
  SAMPLES.every((scope) => {
    const want = valueOf(input, scope)
    const got = valueOf(rewritten, scope)
    return want === undefined || (got !== undefined && agrees(got, want))
  })

// c * base^power, with a base that is x, a, or a bracketed sum
const term = fc
  .tuple(
    fc.constantFrom(1, -1, 2, -3, 4, 6),
    fc.constantFrom('x', 'a', '(x + a)', '(x - 1)', '(2x + 1)'),
    fc.integer({ min: 1, max: 3 }),
  )
  .map(([coefficient, base, power]) => `${coefficient}*${base}^${power}`)

const polynomial = fc
  .tuple(term, term, fc.option(fc.integer({ min: -4, max: 4 }), { nil: undefined }))
  .map(([first, second, constant]) =>
    constant === undefined ? `${first} + ${second}` : `${first} + ${second} + ${constant}`,
  )

const product = fc.tuple(polynomial, polynomial).map(([left, right]) => `(${left})*(${right})`)

test('expand keeps the value of a product of polynomials at every sample', async () => {
  await fc.assert(
    fc.asyncProperty(product, async (input) => {
      const { symbolic } = await calculate(`expand(${input})`, {})
      assert.ok(sameValueEverywhere(input, symbolic), `expand(${input}) = ${symbolic}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('factor keeps the value of a product of polynomials at every sample', async () => {
  await fc.assert(
    fc.asyncProperty(product, async (input) => {
      const { symbolic } = await calculate(`factor(${input})`, {})
      assert.ok(sameValueEverywhere(input, symbolic), `factor(${input}) = ${symbolic}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// The bugs below are minimal inputs that fail today; each is a todo test until it is fixed.

test('factor splits x^2+(a+1)x+a into two factors', async () => {
  const { symbolic } = await calculate('factor(x^2+(a+1)*x+a)', {})
  assert.ok(sameValueEverywhere('x^2+(a+1)*x+a', symbolic), symbolic)
  assert.match(symbolic, /^\(.*\)\s*\*\s*\(.*\)$/, symbolic)
})

test('simplify of a number is that number, with its value', async () => {
  const { symbolic, numeric } = await calculate('simplify(2+3)', {})
  assert.equal(symbolic, '5')
  assert.equal(numeric, '5')
})

test('simplify of a sum of a name with itself is 2x', async () => {
  assert.equal((await calculate('simplify(x+x)', {})).symbolic, '2x')
})

test('simplify keeps the value of a product of polynomials at every sample', async () => {
  await fc.assert(
    fc.asyncProperty(product, async (input) => {
      const { symbolic } = await calculate(`simplify(${input})`, {})
      assert.ok(sameValueEverywhere(input, symbolic), `simplify(${input}) = ${symbolic}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a call of a hyperbolic or reciprocal function, with an inner expression that keeps every sample off its poles;
// a cube root is left out, as a power of a negative base is complex in math.js
const SPECIAL_CALL = fc
  .tuple(
    fc.constantFrom('sinh', 'cosh', 'tanh', 'sec', 'csc', 'cot', 'asinh'),
    fc.constantFrom('x', '(x + a)', '(2x + 1)'),
  )
  .map(([fn, inner]) => `${fn}(${inner})`)

const specialProduct = fc
  .tuple(SPECIAL_CALL, SPECIAL_CALL)
  .map(([left, right]) => `(${left} + 1) * (${right} - a)`)

test('expand keeps the value of a product of hyperbolic and reciprocal calls at every sample', async () => {
  await fc.assert(
    fc.asyncProperty(specialProduct, async (input) => {
      const { symbolic } = await calculate(`expand(${input})`, {})
      assert.ok(sameValueEverywhere(input, symbolic), `expand(${input}) = ${symbolic}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('factor keeps the value of a product of hyperbolic and reciprocal calls at every sample', async () => {
  await fc.assert(
    fc.asyncProperty(specialProduct, async (input) => {
      const { symbolic } = await calculate(`factor(${input})`, {})
      assert.ok(sameValueEverywhere(input, symbolic), `factor(${input}) = ${symbolic}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('simplify keeps the value of a product of hyperbolic and reciprocal calls at every sample', async () => {
  await fc.assert(
    fc.asyncProperty(specialProduct, async (input) => {
      const { symbolic } = await calculate(`simplify(${input})`, {})
      assert.ok(sameValueEverywhere(input, symbolic), `simplify(${input}) = ${symbolic}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('simplify of sec(0) is 1, not a sec call left in place', async () => {
  assert.equal((await calculate('simplify(sec(0))', {})).symbolic, '1')
})

test('simplify of hypot(3, 4) is 5', async () => {
  assert.equal((await calculate('simplify(hypot(3, 4))', {})).symbolic, '5')
})

test('simplify of a complex power is its principal value, as the plain input reads', async () => {
  assert.equal(
    (await calculate('simplify((-8)^(1/3))', {})).numeric,
    (await calculate('(-8)^(1/3)', {})).numeric,
  )
})

test('simplify of a number past 2^53 is exact', async () => {
  assert.equal(
    (await calculate('simplify(1000000000000000000001-1000000000000000000000)', {})).numeric,
    '1',
  )
})

test('simplify of a call CE does not know is its value or an error, not an echo', async () => {
  assert.equal((await calculate('simplify(combinations(5,2))', {})).numeric, '10')
  await assert.rejects(async () => await calculate('simplify(ones(-1))', {}), Error)
})

// functions Compute Engine knows only partly, or not at all: simplify keeps each call as an opaque term
const OPAQUE_FUNCTIONS = ['sinh', 'log2', 'cbrt', 'nthRoot', 'round', 'sec', 'gcd', 'foo']
const opaqueCall = fc.tuple(fc.constantFrom(...OPAQUE_FUNCTIONS), fc.constantFrom('x', 'a*x'))

test('simplify keeps a call of a function it does not know as a term, never an echo or an error', async () => {
  await fc.assert(
    fc.asyncProperty(opaqueCall, async ([name, arg]) => {
      const call = `${name}(${arg})`
      for (const input of [call, `${call}+${call}`]) {
        const { symbolic } = await calculate(`simplify(${input})`, { a: '3' })
        assert.ok(
          symbolic !== '' && !symbolic.startsWith('simplify('),
          `simplify(${input}) = ${symbolic}`,
        )
      }
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('simplify of a call of an unknown function does not declare its name for later inputs', async () => {
  await calculate('simplify(foo(x))', {})
  assert.equal((await calculate('foo(2)', {})).symbolic, 'foo(2)')
})

test('simplify refuses a number-only call beside a name, as the plain input does', async () => {
  await assert.rejects(
    async () => await calculate('simplify(x+ones(-1))', {}),
    /must be positive integers/,
  )
})
