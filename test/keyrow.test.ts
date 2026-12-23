import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KEYROW, insertAtSelection, insertKey, type MathKey } from '../src/keyrow.ts'
import { calculate } from '../src/engine.ts'

const key = (label: string): MathKey => {
  const found = KEYROW.find((k) => k.label === label)
  assert.ok(found, `no key labelled ${label}`)
  return found
}

test('a key inserts at the caret and leaves the caret after it', () => {
  assert.deepEqual(insertKey('2+', 2, 2, key('x')), { text: '2+x', caret: 3 })
})

test('a key replaces the selection', () => {
  assert.deepEqual(insertKey('2 + 3', 2, 3, key('x')), { text: '2 x 3', caret: 3 })
})

test('a key with a caret offset leaves the caret inside its brackets', () => {
  assert.deepEqual(insertKey('', 0, 0, key('√')), { text: 'sqrt()', caret: 5 })
  assert.deepEqual(insertKey('1', 1, 1, key('|x|')), { text: '1abs()', caret: 5 })
})

test('a key inserts at the start and at the end of the text', () => {
  assert.deepEqual(insertKey('x', 0, 0, key('=')), { text: '=x', caret: 1 })
  assert.deepEqual(insertKey('x', 1, 1, key('=')), { text: 'x=', caret: 2 })
})

test('every key has a unique label and a title', () => {
  const labels = KEYROW.map((k) => k.label)
  assert.equal(new Set(labels).size, labels.length)
  for (const k of KEYROW) assert.notEqual(k.title.trim(), '')
})

test('the keys come in the order the two rows show them', () => {
  assert.deepEqual(
    KEYROW.map((k) => k.label),
    ['(', ')', '^', '√', '|x|', 'π', 'e', 'x', '=', ',', '×', '÷'],
  )
})

test('the multiply key shows a cross and inserts a star', () => {
  assert.equal(key('×').title, 'Multiply')
  assert.equal(key('×').insert, '*')
})

test('the variable keys are set in italic, while constants such as e stay upright', () => {
  const italicLabels = KEYROW.filter((k) => k.italic).map((k) => k.label)
  assert.deepEqual(italicLabels, ['|x|', 'x'])
  assert.notEqual(key('e').italic, true)
  assert.notEqual(key('π').italic, true)
})

test('every key inserts text the engine accepts in a valid expression', () => {
  // a comma only separates function arguments, so it is tried inside max()
  const contextOf = (insert: string) => (insert === ',' ? `max(2${insert}3)` : `2${insert}2`)
  for (const k of KEYROW.filter((k) => !/[()]/.test(k.insert))) {
    assert.doesNotThrow(() => calculate(contextOf(k.insert), {}), `key ${k.label}`)
  }
})

test('the function keys insert names the engine knows', () => {
  assert.equal(calculate('sqrt(4)', {}).symbolic, '2')
  assert.equal(calculate('abs(-3)', {}).symbolic, '3')
  assert.equal(calculate(key('π').insert, {}).numeric, String(Math.PI))
  assert.equal(calculate(key('e').insert, {}).numeric, String(Math.E))
})

test('a letter key after a letter gets a star, so the two do not fuse', () => {
  assert.deepEqual(insertKey('x', 1, 1, key('π')), { text: 'x*pi', caret: 4 })
  assert.deepEqual(insertKey('e', 1, 1, key('x')), { text: 'e*x', caret: 3 })
  assert.deepEqual(insertKey('X', 1, 1, key('e')), { text: 'X*e', caret: 3 })
})

test('a letter key before a letter gets a star after it', () => {
  assert.deepEqual(insertKey('x', 0, 0, key('π')), { text: 'pi*x', caret: 2 })
  assert.deepEqual(insertKey('ab', 1, 1, key('x')), { text: 'a*x*b', caret: 3 })
})

test('a letter key after a name ending in digits gets a star, so x1 does not fuse with pi', () => {
  assert.deepEqual(insertKey('x1', 2, 2, key('π')), { text: 'x1*pi', caret: 5 })
  assert.doesNotThrow(() => calculate('x1*pi', {}))
})

test('a letter key after an underscore gets a star, so a_x is not one name', () => {
  assert.deepEqual(insertKey('a_', 2, 2, key('x')), { text: 'a_*x', caret: 4 })
})

test('a letter key before a name starting with an underscore gets a star after it', () => {
  assert.deepEqual(insertKey('_a', 0, 0, key('x')), { text: 'x*_a', caret: 1 })
})

test('a function key next to a letter keeps its caret inside the brackets', () => {
  assert.deepEqual(insertKey('x', 1, 1, key('√')), { text: 'x*sqrt()', caret: 7 })
})

test('no star next to digits, brackets, operators or the ends of the text', () => {
  assert.deepEqual(insertKey('2', 1, 1, key('x')), { text: '2x', caret: 2 })
  assert.deepEqual(insertKey('(1)', 3, 3, key('x')), { text: '(1)x', caret: 4 })
  assert.deepEqual(insertKey('x', 0, 0, key('(')), { text: '(x', caret: 1 })
  assert.deepEqual(insertKey('x*', 2, 2, key('π')), { text: 'x*pi', caret: 4 })
  assert.deepEqual(insertKey('x)', 2, 2, key('π')), { text: 'x)pi', caret: 4 })
  assert.deepEqual(insertKey('', 0, 0, key('π')), { text: 'pi', caret: 2 })
})

test('an e key after a digit gets a star, so 2e is not read as an exponent', () => {
  assert.deepEqual(insertKey('2', 1, 1, key('e')), { text: '2*e', caret: 3 })
})

test('an e key between digits gets a star on both sides', () => {
  assert.deepEqual(insertKey('22', 1, 1, key('e')), { text: '2*e*2', caret: 3 })
})

test('an e key before a digit gets a star after it, so e2 is not one name', () => {
  assert.deepEqual(insertKey('2', 0, 0, key('e')), { text: 'e*2', caret: 1 })
})

test('a letter key before a digit gets a star after it', () => {
  assert.deepEqual(insertKey('2', 0, 0, key('x')), { text: 'x*2', caret: 1 })
  assert.deepEqual(insertKey('3', 0, 0, key('π')), { text: 'pi*3', caret: 2 })
})

test('a digit before x, pi or a function key stays implicit, with no star', () => {
  assert.deepEqual(insertKey('2', 1, 1, key('x')), { text: '2x', caret: 2 })
  assert.deepEqual(insertKey('2', 1, 1, key('π')), { text: '2pi', caret: 3 })
  assert.deepEqual(insertKey('2', 1, 1, key('√')), { text: '2sqrt()', caret: 6 })
})

test('a number ending in more digits still takes a letter key with no star', () => {
  assert.deepEqual(insertKey('22', 2, 2, key('x')), { text: '22x', caret: 3 })
  assert.deepEqual(insertKey('22', 2, 2, key('π')), { text: '22pi', caret: 4 })
})

test('a closing bracket before e gets no star, since (1)e already multiplies', () => {
  assert.deepEqual(insertKey('(1)', 3, 3, key('e')), { text: '(1)e', caret: 4 })
})

test('a starred e between digits evaluates as a product, not as an exponent', () => {
  const starred = insertKey('22', 1, 1, key('e')).text
  assert.equal(starred, '2*e*2')
  assert.ok(Math.abs(Number(calculate(starred, {}).numeric) - 4 * Math.E) < 1e-9)
  assert.equal(calculate('2e2', {}).numeric, '200')
})

test('a letter key replaces a selection and takes the stars from its edges', () => {
  assert.deepEqual(insertKey('x+y', 1, 2, key('π')), { text: 'x*pi*y', caret: 4 })
})

test('a key with no input inserts at the end of the text', () => {
  assert.deepEqual(insertAtSelection('2+', null, key('x')), { text: '2+x', caret: 3 })
})

test('a key with no selection reported inserts at the end of the text', () => {
  const unreported = { selectionStart: null, selectionEnd: null }
  assert.deepEqual(insertAtSelection('2+', unreported, key('x')), { text: '2+x', caret: 3 })
})

test('a key replaces the selection it is given', () => {
  const selected = { selectionStart: 2, selectionEnd: 3 }
  assert.deepEqual(insertAtSelection('2 + 3', selected, key('x')), { text: '2 x 3', caret: 3 })
})
