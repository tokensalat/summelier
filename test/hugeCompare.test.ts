import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// sum-gtdi: two different values that both overflow a double must not compare as equal

const SEED = propertySeed(20261228)
const RUNS = propertyRuns(100, process.env, 10)

/** Never a 'true' anywhere: either a 'too large' error with a hint, or an answer that is false. */
function assertNeverTrue(input: string) {
  let symbolic: string
  try {
    symbolic = calculate(input, {}).symbolic
  } catch (e) {
    const { message, hint } = e as Error & { hint?: string }
    assert.match(message, /too large/i, input)
    assert.ok(hint, `${input} has a hint`)
    return
  }
  assert.match(symbolic, /false/, input)
  assert.doesNotMatch(symbolic, /true/, input)
}

const DIFFERENT_OVERFLOWING = [
  '9^9^9 = 9^9^8',
  'solve(9^9^9 = 9^9^8)',
  '2^2000 = 2^2001',
  'solve(2^2000 = 2^2001)',
  'factorial(200) = factorial(201)',
  '200! = 201!',
  'exp(1000) = exp(1001)',
  '-2^2000 = -2^2001',
  'sqrt(2)^3000 = sqrt(2)^3001',
  '10^1999 = 10^1999+1',
  // the literals round to one double
  '9007199254740993^200 = 9007199254740992^200',
  '1/0 = 2/0',
  // units, complex values and matrices
  '2^2000 km = 2^2001 km',
  '2^2000 i = 2^2001 i',
  '[2^2000] = [2^2001]',
]

for (const input of DIFFERENT_OVERFLOWING) {
  test(`${input} is not true`, () => assertNeverTrue(input))
}

// results of the unchanged code, which the change must keep
const KEPT: readonly (readonly [string, string])[] = [
  // written identically
  ['9^9^9 = 9^9^9', 'true'],
  ['solve(9^9^9 = 9^9^9)', 'true'],
  ['10^10^9 = 10^10^9', 'true'],
  ['(7/3)^9000 = (7/3)^9000', 'true'],
  ['2^2000 = 2^2000', 'true'],
  ['200! = 200!', 'true'],
  ['1/0 = 1/0', 'true'],
  ['2^2000 km = 2^2000 km', 'true'],
  ['2^2000 i = 2^2000 i', 'true'],
  ['[2^2000] = [2^2000]', '[true]'],
  // a side names Infinity
  ['Infinity+1 = Infinity', 'true'],
  ['Infinity*2 = Infinity', 'true'],
  ['2^2000 = Infinity', 'true'],
  ['2 = Infinity', 'false'],
  ['log(0) = -Infinity', 'true'],
  // at most one side overflows
  ['9^9^9 = 1', 'false'],
  ['10^10^9 = 1', 'false'],
  ['2^2000 = 5', 'false'],
  ['2^2000 = -2^2000', 'false'],
  ['2^1999 = 2^2000', 'false'],
  ['1/0 = 0', 'false'],
  ['sqrt(4) = 2', 'true'],
  ['sqrt(4) = 3', 'false'],
  ['2*pi = 6.283185307179586', 'true'],
  ['0.1+0.2 = 0.3', 'true'],
  ['5 km = 5000 @m', 'true'],
  ['2 i = 3 i', 'false'],
  ['[1, 2] = [1, 3]', '[true, false]'],
  ['[2^2000, 1] = [1, 2^2000]', '[false, false]'],
]

for (const [input, expected] of KEPT) {
  test(`${input} stays ${expected}`, () => assert.equal(calculate(input, {}).symbolic, expected))
}

const base = fc.integer({ min: 2, max: 9 })
// 2^1100 already overflows a double
const hugeExponent = fc.integer({ min: 1100, max: 5000 })

test('different powers that both overflow are never true, identical ones always are', () => {
  fc.assert(
    fc.property(base, hugeExponent, hugeExponent, (b, m, n) => {
      fc.pre(m !== n)
      assertNeverTrue(`${b}^${m} = ${b}^${n}`)
      assert.equal(calculate(`${b}^${m} = ${b}^${m}`, {}).symbolic, 'true')
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('small powers compare as their BigInt values', () => {
  const exponent = fc.integer({ min: 0, max: 30 })
  fc.assert(
    fc.property(base, exponent, base, exponent, (a, m, b, n) => {
      const expected = String(BigInt(a) ** BigInt(m) === BigInt(b) ** BigInt(n))
      assert.equal(calculate(`${a}^${m} = ${b}^${n}`, {}).symbolic, expected)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
