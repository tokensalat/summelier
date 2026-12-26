import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate, typesetInput } from '../src/engine.ts'
import { effectiveSource, plan } from '../src/graph.ts'

type AppError = Error & { hint?: string }

const same = (upper: string, lower: string, vars: Record<string, string> = {}) => {
  assert.deepEqual(calculate(upper, vars), calculate(lower, vars), upper)
  assert.equal(typesetInput(upper, vars), typesetInput(lower, vars), upper)
}

test('an uppercase 0X or 0O prefix reads as the lowercase one', () => {
  assert.equal(calculate('0XFF', {}).numeric, '255')
  assert.equal(calculate('0O17', {}).numeric, '15')
  assert.equal(calculate('0XFF+1', {}).numeric, '256')
  assert.equal(calculate('0X0F+1', {}).numeric, '16')
})

test('an uppercase 0B before a digit reads as 0b', () => {
  assert.equal(calculate('0B101', {}).numeric, '5')
  assert.equal(calculate('1+0B11', {}).numeric, '4')
})

test('an uppercase prefix reads in definitions, equations, matrices and calls', () => {
  const { define } = calculate('f(x) = x+0XF', {})
  assert.ok(define)
  assert.equal(calculate('f(1)', { [define.name]: define.expr }).numeric, '16')
  same('f(x) = x+0XF', 'f(x) = x+0xF')
  same('a = 0B101', 'a = 0b101')
  same('x+0XF = 16', 'x+0xF = 16')
  same('[0XF, 0O7; 0B1, 0XA]', '[0xF, 0o7; 0b1, 0xA]')
  same('sin(0XF)', 'sin(0xF)')
  same('hex(0XFF)', 'hex(0xff)')
  same('0XF % of 200', '0xF % of 200')
  same('0XF # 0XFF', '0xF # 0XFF')
  assert.equal(
    calculate('sin(0XF)', {}, false, 'deg').numeric,
    calculate('sin(0xF)', {}, false, 'deg').numeric,
  )
})

test('an uppercase prefix with bad or missing digits is an error with a hint', () => {
  for (const input of ['0XG', '0X', '0O', '1+0X', '0O8', '0B2', '0B12', '0XffI8', '0X1ffi8']) {
    for (const run of [() => calculate(input, {}), () => typesetInput(input, {})]) {
      assert.throws(run, (e: AppError) => !!e.hint, input)
    }
  }
  assert.throws(
    () => calculate('0B1.1i8', {}),
    (e: AppError) => !!e.hint,
  )
  assert.equal(typesetInput('0B1.1i8', {}), typesetInput('0b1.1i8', {}))
})

test('a curve typed for the graph reads an uppercase prefix', () => {
  for (const [src, atZero] of [
    ['x+0XF', 15],
    ['x+0B101', 5],
    ['x+0O17', 15],
  ] as const) {
    for (const angle of ['rad', 'deg'] as const) {
      assert.equal(plan(effectiveSource({ src }, angle), {}).at(0, {}), atZero, src)
    }
  }
})

test('text that is not an uppercase prefix reads as before', () => {
  for (const [input, symbolic] of [
    ['0B', '0'],
    ['0 B', '0'],
    ['1 kB + 0B', '1 kB + 0 B'],
    ['0B to b', '0 B to b'],
    ['0Bytes', '0'],
    ['0 XFF', '0'],
    ['x0XF', 'x0XF'],
    ['a0B1', 'a0B1'],
    ['10XFF', '10 * XFF'],
    ['0.0XF', '0'],
  ]) {
    assert.equal(calculate(input, {}).symbolic, symbolic, input)
  }
  assert.equal(calculate('0xff # 0XFF', {}).numeric, '255')
})

test('an uppercase prefix is not read after an exponent sign or in a name', () => {
  assert.equal(calculate('1e-0X', { X: '4', x: '9' }).numeric, '4')
  assert.equal(calculate('1.e-0X', { X: '4', x: '9' }).numeric, '4')
  assert.equal(calculate('.5e-0X', { X: '4', x: '9' }).numeric, '2')
  assert.equal(calculate('1e+0B1', { B1: '7', b1: '200' }).numeric, '7')
  assert.equal(calculate('1e-0XF', { XF: '3', xF: '100' }).numeric, '3')
  assert.equal(calculate('a$0XF', {}).symbolic, 'a$0XF')
  assert.equal(calculate('$0XF', {}).symbolic, '$0XF')
  assert.equal(calculate('0x1E-0XF', {}).numeric, '15')
  assert.equal(calculate('0X1E-0XF', {}).numeric, '15')
  assert.equal(calculate('a1e-0XF', { a1e: '20' }).numeric, '5')
})
