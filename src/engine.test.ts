import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate } from './engine.ts'

test('definitions are stored and used by later input', () => {
  const { define } = calculate('x = 2+4', {})
  assert.deepEqual(define, { name: 'x', expr: '2 + 4' })
  const r = calculate('x*2', { x: '2 + 4' })
  assert.equal(r.numeric, '12')
  assert.equal(r.symbolic, '12')
})

test('equations are checked or solved, either way round', () => {
  assert.equal(calculate('2+4 = x', {}).symbolic, 'x = 6')
  assert.equal(calculate('x = 2+4', { x: '1' }).define?.expr, '2 + 4')
  assert.equal(calculate('x^2 = 4', {}).symbolic, 'x = [-2,2]')
  assert.equal(calculate('2+4 = 6', {}).symbolic, 'true')
  assert.equal(calculate('2+4 = 7', {}).symbolic, 'false')
})

test('single solutions are stored only when asked', () => {
  assert.equal(calculate('x+2 = 4', {}).define, undefined)
  assert.deepEqual(calculate('x+2 = 4', {}, true).define, { name: 'x', expr: '2' })
  assert.equal(calculate('x^2 = 4', {}, true).define, undefined)
})

test('plain expressions still simplify', () => {
  assert.equal(calculate('2x + x', {}).symbolic, '3*x')
})

test('bad input throws', () => {
  assert.throws(() => calculate('x = x+1', {}), /itself/)
  assert.throws(() => calculate('x+y = 1', {}), /several unknowns/)
  assert.throws(() => calculate('a = b = c', {}), /Only one/)
})
