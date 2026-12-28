import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// sum-gtdi: two different values that both overflow a double must not compare as equal

const SEED = propertySeed(20261228)
const RUNS = propertyRuns(100, process.env, 10)

/** Never a 'true' anywhere: either a 'too large' error with a hint, or an answer that is false. */
async function assertNeverTrue(input: string, vars: Record<string, string> = {}) {
  let symbolic: string
  try {
    symbolic = (await calculate(input, vars)).symbolic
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
  test(`${input} is not true`, async () => await assertNeverTrue(input))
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
  test(`${input} stays ${expected}`, async () =>
    assert.equal((await calculate(input, {})).symbolic, expected))
}

// math.js equal broadcasts a scalar or a smaller matrix over the other side
const BROADCAST = [
  '[2^2000, 2^2000] = 2^2001',
  '2^2001 = [2^2000, 2^2000]',
  '[2^2000, 3] = 2^2001',
  '[2^2000 km, 2^2000 km] = 2^2001 km',
  '[[2^2000,1],[2,3]] = [2^2001, 1]',
]

for (const input of BROADCAST) {
  test(`${input} has no true entry`, async () => await assertNeverTrue(input))
}

test('[2^2000, 2^2000] = 5 stays [false, false]', async () =>
  assert.equal((await calculate('[2^2000, 2^2000] = 5', {})).symbolic, '[false, false]'))

// stored variables and functions are compared by what they stand for, not by their names
// (a bare `a = ...` would assign to a instead of comparing it)
const POWER = { a: '2^2000' }
const INFINITE = { a: 'Infinity' }
const FUNCTION = { f: 'f(x) = 2^x' }
const ROUNDED = { a: '9007199254740993^200', b: '9007199254740992^200' }

const STORED_TRUE: readonly (readonly [string, Record<string, string>])[] = [
  ['2^2000 = a', POWER],
  ['(a) = 2^2000', POWER],
  ['2*a = a', INFINITE],
  ['1/0 = a', INFINITE],
  ['log(0) = -a', INFINITE],
  ['f(2000) = 2^2000', FUNCTION],
  ['f(2000) = f(2000)', FUNCTION],
  ['solve(f(2000) = 2^2000)', FUNCTION],
]

for (const [input, vars] of STORED_TRUE) {
  test(`${input} with ${JSON.stringify(vars)} stays true`, async () =>
    assert.equal((await calculate(input, vars)).symbolic, 'true'))
}

const STORED_DIFFERENT: readonly (readonly [string, Record<string, string>])[] = [
  ['2^2001 = a', POWER],
  ['f(2000) = f(2001)', FUNCTION],
  ['a*1 = b*1', ROUNDED],
]

for (const [input, vars] of STORED_DIFFERENT) {
  test(`${input} with ${JSON.stringify(vars)} is not true`, async () =>
    await assertNeverTrue(input, vars))
}

const base = fc.integer({ min: 2, max: 9 })
// 2^1100 already overflows a double
const hugeExponent = fc.integer({ min: 1100, max: 5000 })

test('different powers that both overflow are never true, identical ones always are', async () => {
  await fc.assert(
    fc.asyncProperty(base, hugeExponent, hugeExponent, async (b, m, n) => {
      fc.pre(m !== n)
      await assertNeverTrue(`${b}^${m} = ${b}^${n}`)
      assert.equal((await calculate(`${b}^${m} = ${b}^${m}`, {})).symbolic, 'true')
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('stored and broadcast powers that overflow follow the same rule', async () => {
  await fc.assert(
    fc.asyncProperty(base, hugeExponent, hugeExponent, async (b, m, n) => {
      fc.pre(m !== n)
      const vars = { a: `${b}^${m}`, f: `f(x) = ${b}^x` }
      await assertNeverTrue(`(a) = ${b}^${n}`, vars)
      await assertNeverTrue(`f(${m}) = f(${n})`, vars)
      await assertNeverTrue(`[${b}^${m}, ${b}^${m}] = ${b}^${n}`)
      assert.equal((await calculate(`(a) = ${b}^${m}`, vars)).symbolic, 'true')
      assert.equal((await calculate(`f(${m}) = ${b}^${m}`, vars)).symbolic, 'true')
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('small powers compare as their BigInt values', async () => {
  const exponent = fc.integer({ min: 0, max: 30 })
  await fc.assert(
    fc.asyncProperty(base, exponent, base, exponent, async (a, m, b, n) => {
      const expected = String(BigInt(a) ** BigInt(m) === BigInt(b) ** BigInt(n))
      assert.equal((await calculate(`${a}^${m} = ${b}^${n}`, {})).symbolic, expected)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
