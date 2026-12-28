import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'
import { mathText } from '../src/mathtext.ts'

test('a number times a single-letter name joins with nothing', () => {
  assert.equal(mathText(['Multiply', 2, 'x']), '2x')
})

test('a number times a longer name is separated by a space, never glued', () => {
  assert.equal(mathText(['Multiply', 32, 'Bit', 'Byte']), '32 * Bit * Byte')
  assert.equal(mathText(['Multiply', 2, 'Bit']), '2 * Bit')
})

test('a product of names is written with *', () => {
  assert.equal(mathText(['Multiply', 'Bit', 'Byte']), 'Bit * Byte')
})

test('a root is written as a power, as math.js reads it', () => {
  assert.equal(mathText(['Root', 2, 3]), '2^(1/3)')
  assert.equal(mathText(['Root', 'x', 3]), 'x^(1/3)')
})

test('Arsinh is written as asinh, which math.js reads back', () => {
  assert.equal(mathText(['Arsinh', 'x']), 'asinh(x)')
})

test('a one-argument Log is base 10, so it is written with base 10', () => {
  assert.equal(mathText(['Log', 'x']), 'log(x, 10)')
  assert.equal(mathText(['Log', 'x', 2]), 'log(x, 2)')
})

test('an absolute value is written as abs, which math.js reads back', () => {
  assert.equal(mathText(['Abs', 'foo']), 'abs(foo)')
})

test('an imaginary unit is written as i, with its real part when it has one', () => {
  assert.equal(mathText(['Complex', 0, 1]), 'i')
  assert.equal(mathText(['Complex', 0, -2]), '-2i')
  assert.equal(mathText(['Complex', 2, 3]), '2 + 3i')
})

test('a matrix is written in brackets, with a root in a cell written as a power', () => {
  assert.equal(mathText(['List', ['List', 1, 2], ['List', 3, 4]]), '[[1, 2], [3, 4]]')
  assert.equal(mathText(['List', ['List', ['Root', 'aa', 4], 2]]), '[[aa^(1/4), 2]]')
})

test('a result with a matrix that holds a root reads back as the same matrix', async () => {
  const { symbolic } = await calculate('limit([sqrt(sqrt(aa)) / 2, 1; 1, 1], x, 0)', {})
  assert.ok(!symbolic.includes('root'), symbolic)
  assert.equal((await calculate(symbolic, {})).symbolic, '[[1 / 2 * aa ^ (1 / 4), 1], [1, 1]]')
})

test('a limit that is a root reads back as the same power', async () => {
  const { symbolic } = await calculate('limit((aa+x)^(1/4), x, 0)', {})
  assert.equal(symbolic, 'aa^(1/4)')
  assert.equal((await calculate(symbolic, {})).symbolic, symbolic)
})

test('inverse hyperbolic names are written as math.js reads them', () => {
  assert.equal(mathText(['Arcosh', 'x']), 'acosh(x)')
  assert.equal(mathText(['Artanh', 'x']), 'atanh(x)')
})

test('an integral that is an inverse hyperbolic reads back at its point', async () => {
  const { symbolic } = await calculate('integrate(1/sqrt(x^2-1), x)', {})
  // Compute Engine may write it as acosh(x) or as a log, which differ by at most a constant
  const offset = (x: number) => (evaluate(symbolic, { x }) as number) - Math.acosh(x)
  for (const x of [1.5, 2, 10]) assert.ok(Math.abs(offset(x) - offset(3)) < 1e-12, symbolic)
})
