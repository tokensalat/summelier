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

test('the natural log of a positive decimal is the same number as log of it', () => {
  fc.assert(
    fc.property(positive, (x) => {
      assert.equal(numericOf(`ln(${x})`), numericOf(`log(${x})`), `${x}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the natural log of 2 has its decimal value, as log(2) does', () => {
  assert.equal(numericOf('ln(2)'), numericOf('log(2)'))
})

test('the natural log of e is the whole number 1', () => {
  assert.equal(numericOf('ln(e)'), '1')
})

test('e to the natural log of 3 is the whole number 3', () => {
  assert.equal(numericOf('e^(ln(3))'), '3')
})

test('the natural log of a variable shows the number its value gives', () => {
  assert.equal(calculate('ln(x)', { x: '2' }).numeric, numericOf('log(2)'))
})

test('the natural log in degree mode has the same number as in radians', () => {
  assert.equal(calculate('ln(2)', NO_VARS, false, 'deg').numeric, numericOf('log(2)'))
})

test('the preview of the natural log shows its number', () => {
  assert.equal(preview('ln(2)', NO_VARS)?.numeric, numericOf('log(2)'))
})

test('a stored function of the natural log gives its number when called', () => {
  assert.equal(calculate('f(2)', { f: 'f(x) = ln(x)' }).numeric, numericOf('log(2)'))
})

test('a plotted natural log has the natural log at each point', () => {
  assert.ok(agrees(plan('ln(x)', NO_VARS).at(2, {}), Math.LN2))
})

test('the logarithm of a positive decimal in a whole base is the same number as log in that base', () => {
  fc.assert(
    fc.property(positive, base, (x, b) => {
      assert.equal(numericOf(`ln(${x}, ${b})`), numericOf(`log(${x}, ${b})`), `${x} in base ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the logarithm of 8 in base 2 is the whole number 3', () => {
  assert.equal(numericOf('ln(8, 2)'), '3')
})

test('a plotted logarithm in base 2 has the logarithm at each point', () => {
  assert.ok(agrees(plan('ln(x, 2)', NO_VARS).at(8, {}), 3))
})

test('an equation with ln of x solves as the same equation with log does', () => {
  assert.equal(calculate('ln(x) = 1', NO_VARS).symbolic, calculate('log(x) = 1', NO_VARS).symbolic)
})

test('a variable named ln before a bracket is not a product: ln(2) is the natural log', () => {
  assert.equal(calculate('ln(2)', { ln: '3' }).numeric, numericOf('log(2)'))
})

const namesLnNotLog = (e: Error) => /\bln\b/.test(e.message) && !/\blog\b/.test(e.message)

test('a list given to ln is refused with an error that names ln, not log', () => {
  assert.throws(() => calculate('ln([1,2])', NO_VARS), namesLnNotLog)
})

test('a unit given to ln is refused with an error that names ln, not log', () => {
  assert.throws(() => calculate('ln(5 cm)', NO_VARS), namesLnNotLog)
})

test('a variable named ln keeps its value and is not the natural log', () => {
  assert.equal(calculate('ln + 1', { ln: '3' }).numeric, '4')
})

test('a function named ln keeps the definition the user gave it', () => {
  assert.equal(calculate('ln(3)', { ln: 'ln(x) = 2x' }).numeric, '6')
})

test(
  'the real root of -16 with an even index has the value 4i, as sqrt(-16) does',
  {
    todo: 'nthRoot of a negative with an even index shows no numeric value',
  },
  () => {
    assert.equal(numericOf('nthRoot(-16, 2)'), '4i')
  },
)
