import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import { plan } from '../src/graph.ts'
import { preview } from '../src/preview.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261231)
const RUNS = propertyRuns(120)
const RELATIVE_TOLERANCE = 1e-12
const NO_VARS = {}

const numericOf = async (input: string) => (await calculate(input, NO_VARS)).numeric

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))

// positive decimals with up to three places, from 0.001 to 1000
const positive = fc.integer({ min: 1, max: 1_000_000 }).map((milli) => milli / 1000)
const base = fc.integer({ min: 2, max: 10 })
const whole = fc.integer({ min: 1, max: 100 })

test('the natural log of a positive decimal is the value Math.log gives', async () => {
  await fc.assert(
    fc.asyncProperty(positive, async (x) => {
      assert.ok(agrees(Number(await numericOf(`log(${x})`)), Math.log(x)), `${x}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a logarithm in base b is the natural log divided by the natural log of b', async () => {
  await fc.assert(
    fc.asyncProperty(positive, base, async (x, b) => {
      const inBase = Number(await numericOf(`log(${x}, ${b})`))
      assert.ok(agrees(inBase, Math.log(x) / Math.log(b)), `${x} in base ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a whole power of a whole number has the exact power as its root back', async () => {
  await fc.assert(
    fc.asyncProperty(whole, fc.integer({ min: 2, max: 5 }), async (k, n) => {
      const power = k ** n
      assert.ok(agrees(Number(await numericOf(`(${power})^(1/${n})`)), k), `${power}^(1/${n})`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the real cube root of a negative whole cube is the negated root', async () => {
  await fc.assert(
    fc.asyncProperty(whole, async (k) => {
      assert.equal(await numericOf(`nthRoot(${-(k ** 3)}, 3)`), String(-k))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the principal cube root of -8 is 1 plus i times the square root of 3', async () => {
  const [real, imaginary] = (await numericOf('(-8)^(1/3)')).split(' + ')
  assert.ok(agrees(Number(real), 1), real)
  assert.ok(agrees(Number(imaginary.replace('i', '')), Math.sqrt(3)), imaginary)
})

test('the natural log of a positive decimal is the same number as log of it', async () => {
  await fc.assert(
    fc.asyncProperty(positive, async (x) => {
      assert.equal(await numericOf(`ln(${x})`), await numericOf(`log(${x})`), `${x}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the natural log of 2 has its decimal value, as log(2) does', async () => {
  assert.equal(await numericOf('ln(2)'), await numericOf('log(2)'))
})

test('the natural log of e is the whole number 1', async () => {
  assert.equal(await numericOf('ln(e)'), '1')
})

test('e to the natural log of 3 is the whole number 3', async () => {
  assert.equal(await numericOf('e^(ln(3))'), '3')
})

test('the natural log of a variable shows the number its value gives', async () => {
  assert.equal((await calculate('ln(x)', { x: '2' })).numeric, await numericOf('log(2)'))
})

test('the natural log in degree mode has the same number as in radians', async () => {
  assert.equal((await calculate('ln(2)', NO_VARS, false, 'deg')).numeric, await numericOf('log(2)'))
})

test('the preview of the natural log shows its number', async () => {
  assert.equal((await preview('ln(2)', NO_VARS))?.numeric, await numericOf('log(2)'))
})

test('a stored function of the natural log gives its number when called', async () => {
  assert.equal((await calculate('f(2)', { f: 'f(x) = ln(x)' })).numeric, await numericOf('log(2)'))
})

test('a plotted natural log has the natural log at each point', () => {
  assert.ok(agrees(plan('ln(x)', NO_VARS).at(2, {}), Math.LN2))
})

test('the logarithm of a positive decimal in a whole base is the same number as log in that base', async () => {
  await fc.assert(
    fc.asyncProperty(positive, base, async (x, b) => {
      assert.equal(
        await numericOf(`ln(${x}, ${b})`),
        await numericOf(`log(${x}, ${b})`),
        `${x} in base ${b}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the logarithm of 8 in base 2 is the whole number 3', async () => {
  assert.equal(await numericOf('ln(8, 2)'), '3')
})

test('a plotted logarithm in base 2 has the logarithm at each point', () => {
  assert.ok(agrees(plan('ln(x, 2)', NO_VARS).at(8, {}), 3))
})

test('an equation with ln of x solves as the same equation with log does', async () => {
  assert.equal(
    (await calculate('ln(x) = 1', NO_VARS)).symbolic,
    (await calculate('log(x) = 1', NO_VARS)).symbolic,
  )
})

test('a variable named ln before a bracket is not a product: ln(2) is the natural log', async () => {
  assert.equal((await calculate('ln(2)', { ln: '3' })).numeric, await numericOf('log(2)'))
})

const namesLnNotLog = (e: Error) => /\bln\b/.test(e.message) && !/\blog\b/.test(e.message)

test('a list given to ln is refused with an error that names ln, not log', async () => {
  await assert.rejects(async () => await calculate('ln([1,2])', NO_VARS), namesLnNotLog)
})

test('a unit given to ln is refused with an error that names ln, not log', async () => {
  await assert.rejects(async () => await calculate('ln(5 cm)', NO_VARS), namesLnNotLog)
})

test('a variable named ln keeps its value and is not the natural log', async () => {
  assert.equal((await calculate('ln + 1', { ln: '3' })).numeric, '4')
})

test('a function named ln keeps the definition the user gave it', async () => {
  assert.equal((await calculate('ln(3)', { ln: 'ln(x) = 2x' })).numeric, '6')
})

test(
  'the real root of -16 with an even index has the value 4i, as sqrt(-16) does',
  {
    todo: 'nthRoot of a negative with an even index shows no numeric value',
  },
  async () => {
    assert.equal(await numericOf('nthRoot(-16, 2)'), '4i')
  },
)
