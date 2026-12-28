import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate } from '../src/engine.ts'

const symbolicOf = async (input: string, vars: Record<string, string> = {}) =>
  (await calculate(input, vars)).symbolic

// the first 1500 primes, by a sieve, so a sum of their reciprocals is a long literal input; math.js overflows its
// stack compiling a sum of 2000
const primesUpTo = (limit: number): number[] => {
  const composite = new Uint8Array(limit + 1)
  const primes: number[] = []
  for (let n = 2; n <= limit; n++) {
    if (composite[n]) continue
    primes.push(n)
    for (let m = n * n; m <= limit; m += n) composite[m] = 1
  }
  return primes
}
const FIRST_PRIMES = primesUpTo(20000).slice(0, 1500)
const primeReciprocalSum = FIRST_PRIMES.map((p) => `1/${p}`).join('+')

test('a decimal sum equal to its decimal is true exactly', async () => {
  assert.equal(await symbolicOf('0.1+0.2 = 0.3'), 'true')
})

test('a third is not a decimal that rounds to it', async () => {
  assert.equal(await symbolicOf('1/3 = 0.3333333333333333'), 'false')
})

test('a third times three is one exactly', async () => {
  assert.equal(await symbolicOf('1/3*3 = 1'), 'true')
})

test('a decimal one ulp of a double away from another is not equal', async () => {
  assert.equal(await symbolicOf('0.1+0.2 = 0.30000000000000004'), 'false')
})

test('exponent notation compares exactly, both ways', async () => {
  assert.equal(await symbolicOf('2.5e-3 = 0.0025'), 'true')
  assert.equal(await symbolicOf('2.5E3 = 2500'), 'true')
  assert.equal(await symbolicOf('1.5e3 = 1500.0000000000001'), 'false')
})

test('a fraction() call compares exactly like its division', async () => {
  assert.equal(await symbolicOf('fraction(1,3)*3 = 1'), 'true')
  assert.equal(await symbolicOf('fraction(1,3) = 1/3'), 'true')
})

test('a bracketed power of a rational compares exactly', async () => {
  assert.equal(await symbolicOf('(1/3)^2 = 1/9'), 'true')
  assert.equal(await symbolicOf('2^-2 = 0.25'), 'true')
})

test('a whole number past 2^53 compares exactly in solve', async () => {
  assert.equal(await symbolicOf('solve(12345678901234567890 = 12345678901234567891)'), 'false')
  assert.equal(await symbolicOf('solve(12345678901234567890 = 12345678901234567890)'), 'true')
})

test('a decimal stored by solve keeps the tolerant comparison, as its stored double is rounded', async () => {
  const stored = (await calculate('3x = 1.1', {}, true)).define
  assert.ok(stored, 'solve stores x')
  assert.equal(await symbolicOf('3*x = 1.1', { [stored.name]: stored.expr }), 'true')
})

test('a variable keeps the tolerant comparison, whatever digits it holds', async () => {
  assert.equal(
    await symbolicOf('a+0 = 12345678901234567891', { a: '12345678901234567890' }),
    'true',
  )
})

test('an ans keeps the tolerant comparison', async () => {
  const previous = await calculate('0.1+0.2', {})
  assert.equal(await symbolicOf('ans*3 = 0.9', { ans: previous.ans ?? '' }), 'true')
})

test('a user function keeps the tolerant comparison', async () => {
  const vars = { f: 'f(x) = x + 12345678901234567890' }
  assert.equal(await symbolicOf('f(0) = 12345678901234567891', vars), 'true')
})

test('a huge power is not computed and keeps the tolerant answer', async () => {
  assert.equal(await symbolicOf('10^10^9 = 10^10^9'), 'true')
  assert.equal(await symbolicOf('10^10^9 = 1'), 'false')
})

test('a power of 1 or -1 is exact however large its exponent', async () => {
  assert.equal(await symbolicOf('1^10^9 = 1'), 'true')
  assert.equal(await symbolicOf('(-1)^10^9 = 1'), 'true')
})

test('a power past the digit budget keeps the tolerant answer', async () => {
  assert.equal(await symbolicOf('(7/3)^9000 = (7/3)^9000'), 'true')
  assert.equal(await symbolicOf('(7/3)^-9000 = 1'), 'false')
})

test('a literal with an exponent past the digit budget keeps the tolerant answer', async () => {
  assert.equal(await symbolicOf('1e-10000000000000000 = 0'), 'true')
})

test('an infinite literal is not held exactly and does not throw', async () => {
  assert.equal(await symbolicOf('1e10000000000000000 = 1'), 'false')
})

test('a sum of 1500 prime reciprocals over the digit budget returns at once', async () => {
  const started = Date.now()
  assert.equal(await symbolicOf(`${primeReciprocalSum} = ${primeReciprocalSum}`), 'true')
  assert.ok(Date.now() - started < 5000, 'within 5 seconds')
})

test('sqrt keeps its tolerant comparison', async () => {
  assert.equal(await symbolicOf('sqrt(4) = 2'), 'true')
})

test('an equation with pi keeps its tolerant comparison', async () => {
  assert.equal(await symbolicOf('2*pi = 6.283185307179586'), 'true')
})

test('division by zero keeps its current answer', async () => {
  assert.equal(await symbolicOf('1/0 = 1/0'), 'true')
})

test('a user function named fraction is compared as the function, not the built-in', async () => {
  const vars = { fraction: 'fraction(t) = 2t' }
  assert.equal(await symbolicOf('fraction(1) = 2', vars), 'true')
  assert.equal(await symbolicOf('fraction(1) = 1', vars), 'false')
})

test('solve of a user function named fraction is compared as the function', async () => {
  const vars = { fraction: 'fraction(t) = 2t' }
  assert.equal(await symbolicOf('solve(fraction(1) = 2)', vars), 'true')
  assert.equal(await symbolicOf('solve(fraction(1) = 1)', vars), 'false')
})
