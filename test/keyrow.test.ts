import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KEYROW, insertKey, type MathKey } from '../src/keyrow.ts'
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

test('the keys come in the order the row shows them', () => {
  assert.deepEqual(
    KEYROW.map((k) => k.label),
    ['(', ')', '^', '√', 'π', 'x', '=', ',', '|x|', 'e', '·', '÷'],
  )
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
