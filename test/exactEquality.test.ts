import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate } from '../src/engine.ts'

const symbolicOf = (input: string, vars: Record<string, string> = {}) =>
  calculate(input, vars).symbolic

test('a decimal sum equal to its decimal is true exactly', () => {
  assert.equal(symbolicOf('0.1+0.2 = 0.3'), 'true')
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

test('a huge exponent is refused rather than computed', () => {
  assert.throws(() => calculate('10^10^9 = 10^10^9', {}), /too large to compare exactly/i)
})

test('a huge exponent in solve is refused rather than computed', () => {
  assert.throws(() => calculate('solve(10^10^9 = 1)', {}), /too large to compare exactly/i)
})

test('a whole number past 2^53 compares exactly in solve', () => {
  assert.equal(symbolicOf('solve(12345678901234567890 = 12345678901234567891)'), 'false')
  assert.equal(symbolicOf('solve(12345678901234567890 = 12345678901234567890)'), 'true')
})

test('a stored variable is compared by the digits it was typed with', () => {
  const vars = { a: '12345678901234567890' }
  assert.equal(symbolicOf('a+0 = 12345678901234567891', vars), 'false')
  assert.equal(symbolicOf('a+0 = 12345678901234567890', vars), 'true')
})

test('a user function is compared by the digits in its body', () => {
  const vars = { f: 'f(x) = x + 12345678901234567890' }
  assert.equal(symbolicOf('f(0) = 12345678901234567891', vars), 'false')
  assert.equal(symbolicOf('f(1) = 12345678901234567891', vars), 'true')
})

test('a function argument past 2^53 keeps its digits', () => {
  const vars = { f: 'f(x) = x' }
  assert.equal(symbolicOf('f(12345678901234567890) = 12345678901234567891', vars), 'false')
})

test('a stored ans compares by the digits it was stored with', () => {
  assert.equal(symbolicOf('ans+0 = 12345678901234567891', { ans: '12345678901234567890' }), 'false')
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
