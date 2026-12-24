import assert from 'node:assert/strict'
import { test } from 'node:test'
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

test('an absolute value is written as abs, which math.js reads back', () => {
  assert.equal(mathText(['Abs', 'foo']), 'abs(foo)')
})

test('an imaginary unit is written as i, with its real part when it has one', () => {
  assert.equal(mathText(['Complex', 0, 1]), 'i')
  assert.equal(mathText(['Complex', 0, -2]), '-2i')
  assert.equal(mathText(['Complex', 2, 3]), '2 + 3i')
})
