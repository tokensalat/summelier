import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate } from '../src/engine.ts'

const symbolicOf = (input: string, vars: Record<string, string> = {}) =>
  calculate(input, vars).symbolic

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

test('a decimal sum equal to its decimal is true exactly', () => {
  assert.equal(symbolicOf('0.1+0.2 = 0.3'), 'true')
})

test('a third is not a decimal that rounds to it', () => {
  assert.equal(symbolicOf('1/3 = 0.3333333333333333'), 'false')
})

test('a third times three is one exactly', () => {
  assert.equal(symbolicOf('1/3*3 = 1'), 'true')
})

test('a decimal one ulp of a double away from another is not equal', () => {
  assert.equal(symbolicOf('0.1+0.2 = 0.30000000000000004'), 'false')
})

test('exponent notation compares exactly, both ways', () => {
  assert.equal(symbolicOf('2.5e-3 = 0.0025'), 'true')
  assert.equal(symbolicOf('2.5E3 = 2500'), 'true')
  assert.equal(symbolicOf('1.5e3 = 1500.0000000000001'), 'false')
})

test('a fraction() call compares exactly like its division', () => {
  assert.equal(symbolicOf('fraction(1,3)*3 = 1'), 'true')
  assert.equal(symbolicOf('fraction(1,3) = 1/3'), 'true')
})

test('a bracketed power of a rational compares exactly', () => {
  assert.equal(symbolicOf('(1/3)^2 = 1/9'), 'true')
  assert.equal(symbolicOf('2^-2 = 0.25'), 'true')
})

test('a whole number past 2^53 compares exactly in solve', () => {
  assert.equal(symbolicOf('solve(12345678901234567890 = 12345678901234567891)'), 'false')
  assert.equal(symbolicOf('solve(12345678901234567890 = 12345678901234567890)'), 'true')
})

test('a decimal stored by solve keeps the tolerant comparison, as its stored double is rounded', () => {
  const stored = calculate('3x = 1.1', {}, true).define
  assert.ok(stored, 'solve stores x')
  assert.equal(symbolicOf('3*x = 1.1', { [stored.name]: stored.expr }), 'true')
})

test('a variable keeps the tolerant comparison, whatever digits it holds', () => {
  assert.equal(symbolicOf('a+0 = 12345678901234567891', { a: '12345678901234567890' }), 'true')
})

test('an ans keeps the tolerant comparison', () => {
  const previous = calculate('0.1+0.2', {})
  assert.equal(symbolicOf('ans*3 = 0.9', { ans: previous.ans ?? '' }), 'true')
})

test('a user function keeps the tolerant comparison', () => {
  const vars = { f: 'f(x) = x + 12345678901234567890' }
  assert.equal(symbolicOf('f(0) = 12345678901234567891', vars), 'true')
})

test('a huge power is not computed and keeps the tolerant answer', () => {
  assert.equal(symbolicOf('10^10^9 = 10^10^9'), 'true')
  assert.equal(symbolicOf('10^10^9 = 1'), 'false')
})

test('a power of 1 or -1 is exact however large its exponent', () => {
  assert.equal(symbolicOf('1^10^9 = 1'), 'true')
  assert.equal(symbolicOf('(-1)^10^9 = 1'), 'true')
})

test('a power past the digit budget keeps the tolerant answer', () => {
  assert.equal(symbolicOf('(7/3)^9000 = (7/3)^9000'), 'true')
  assert.equal(symbolicOf('(7/3)^-9000 = 1'), 'false')
})

test('a literal with an exponent past the digit budget keeps the tolerant answer', () => {
  assert.equal(symbolicOf('1e-10000000000000000 = 0'), 'true')
})

test('an infinite literal is not held exactly and does not throw', () => {
  assert.equal(symbolicOf('1e10000000000000000 = 1'), 'false')
})

test('a sum of 1500 prime reciprocals over the digit budget returns at once', () => {
  const started = Date.now()
  assert.equal(symbolicOf(`${primeReciprocalSum} = ${primeReciprocalSum}`), 'true')
  assert.ok(Date.now() - started < 5000, 'within 5 seconds')
})

test('sqrt keeps its tolerant comparison', () => {
  assert.equal(symbolicOf('sqrt(4) = 2'), 'true')
})

test('an equation with pi keeps its tolerant comparison', () => {
  assert.equal(symbolicOf('2*pi = 6.283185307179586'), 'true')
})

test('division by zero keeps its current answer', () => {
  assert.equal(symbolicOf('1/0 = 1/0'), 'true')
})

test('a user function named fraction is compared as the function, not the built-in', () => {
  const vars = { fraction: 'fraction(t) = 2t' }
  assert.equal(symbolicOf('fraction(1) = 2', vars), 'true')
  assert.equal(symbolicOf('fraction(1) = 1', vars), 'false')
})

test('solve of a user function named fraction is compared as the function', () => {
  const vars = { fraction: 'fraction(t) = 2t' }
  assert.equal(symbolicOf('solve(fraction(1) = 2)', vars), 'true')
  assert.equal(symbolicOf('solve(fraction(1) = 1)', vars), 'false')
})
