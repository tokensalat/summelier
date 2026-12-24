import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Unit } from 'mathjs'
import { evaluate, parse } from '../src/math.ts'
import { formatUnit, formatValue, isSingleLetterUnit, unitNameOf } from '../src/math.ts'

test('@ may start a name, so 3 @m parses as a product of 3 and the metre', () => {
  assert.equal(parse('3 @m').toString(), '3 @m')
  assert.equal(parse('10 km/@h').toString(), '10 km / @h')
})

test('a bare single letter is never a unit: evaluating it has no value', () => {
  assert.throws(() => evaluate('3*m'), /Undefined symbol m/)
  assert.throws(() => evaluate('5 cm in m'), /Undefined symbol m/)
})

test('@m evaluates to the metre, and a bare letter stays free beside it', () => {
  assert.equal(formatUnit(evaluate('3 @m') as Unit), '3 @m')
  assert.throws(() => evaluate('3 @m + 2a'), /Undefined symbol a/)
})

test('multi-letter units and the constants e, i and pi are unchanged', () => {
  assert.equal(formatUnit(evaluate('5 cm') as Unit), '5 cm')
  assert.equal(evaluate('e'), Math.E)
  assert.equal(evaluate('pi'), Math.PI)
  assert.equal(evaluate('i').toString(), 'i')
})

test('a single-letter unit name is one letter with no prefix', () => {
  assert.equal(isSingleLetterUnit('m'), true)
  assert.equal(isSingleLetterUnit('cm'), false)
  assert.equal(isSingleLetterUnit('e'), false)
  assert.equal(isSingleLetterUnit('i'), false)
})

test('@ names a single-letter unit, and a longer unit names itself', () => {
  assert.equal(unitNameOf('@m'), 'm')
  assert.equal(unitNameOf('@h'), 'h')
  assert.equal(unitNameOf('cm'), 'cm')
  assert.equal(unitNameOf('min'), 'min')
})

test('a bare single letter and @ on a non-unit name name no unit', () => {
  assert.equal(unitNameOf('m'), undefined)
  assert.equal(unitNameOf('x'), undefined)
  assert.equal(unitNameOf('@cm'), undefined)
  assert.equal(unitNameOf('@x'), undefined)
  assert.equal(unitNameOf('@'), undefined)
})

test('a unit is written with @ on its single letters, so it reads back as the same unit', () => {
  assert.equal(formatUnit(evaluate('3 @m/@s^2') as Unit), '3 @m / @s^2')
  assert.equal(formatUnit(evaluate('90 cm to @m') as Unit), '0.9 @m')
  const written = formatUnit(evaluate('3 @m/@s^2') as Unit)
  assert.equal(formatUnit(evaluate(written) as Unit), written)
})

test('a matrix of units writes @ on each single-letter unit, in brackets as math.js does', () => {
  assert.equal(formatValue(evaluate('[1 @m, 2 @m]')), '[1 @m, 2 @m]')
  assert.equal(formatValue(evaluate('[[1 @m], [2 cm]]')), '[[1 @m], [2 cm]]')
})

test('a plain list joins its items with commas, as String does', () => {
  assert.equal(formatValue(evaluate('size([1,2;3,4])')), '2,2')
})

test('a plain number or text is printed as String prints it', () => {
  assert.equal(formatValue(2.5), '2.5')
  assert.equal(formatValue(evaluate('2 + 3i')), '2 + 3i')
})
