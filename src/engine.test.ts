import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate, locate, splitStatements } from './engine.ts'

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

test('errors carry a hint at what was meant', () => {
  assert.throws(
    () => calculate('a=3, b=4', {}),
    (e: { hint?: string }) => e.hint?.includes('"a=3; b=4"') ?? false,
  )
})

test('unsolvable equations explain what can be solved', () => {
  assert.throws(
    () => calculate('sin(x) = 0', {}),
    (e: Error & { hint?: string }) =>
      /not a polynomial/.test(e.message) && /polynomial/.test(e.hint ?? ''),
  )
})

test('bad input throws', () => {
  assert.throws(() => calculate('x = x+1', {}), /itself/)
  assert.throws(() => calculate('x+y = 1', {}), /several unknowns/)
  assert.throws(() => calculate('a = b = c', {}), /Only one/)
})

test('statements split on ; and newline, not inside brackets', () => {
  assert.deepEqual(splitStatements('x = 1; y = [1,2;3,4]\nz = 3\n\n'), [
    'x = 1',
    'y = [1,2;3,4]',
    'z = 3',
  ])
})

test('syntax errors point at the failing position', () => {
  const err = (input: string) => {
    try {
      calculate(input, {})
    } catch (e) {
      return e as Error & { pos?: number }
    }
    throw new Error('expected an error')
  }
  const e = err('(x+4')
  assert.equal(e.pos, 4)
  assert.equal(e.message, 'Parenthesis ) expected')
  assert.deepEqual(locate('(x+4', 4), { before: '(x+4', at: '\u00a0', after: '', col: 4, rest: '' })
  assert.equal(err('y = (2+').pos, 7) // offset into the right-hand side
  assert.deepEqual(locate('a\n(b\nc', 3), { before: 'a\n(', at: 'b', after: '', col: 1, rest: 'c' })
})
