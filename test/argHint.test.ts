import assert from 'node:assert/strict'
import { test } from 'node:test'
import { argumentHint, type SignaturePart } from '../src/argHint.ts'
import type { Vars } from '../src/engine.ts'

/** The signature as text, the highlighted argument in angle brackets. */
const shown = (text: string, caret = text.length, vars: Vars = {}) => {
  const parts: readonly SignaturePart[] | undefined = argumentHint(text, caret, vars)
  return parts?.map((p) => (p.current ? `<${p.text}>` : p.text)).join('')
}

test('the caret right after the opening bracket shows the first argument highlighted', () => {
  assert.equal(shown('diff('), 'diff(<expr> [, var])')
})

test('a comma moves the highlight to the variable', () => {
  assert.equal(shown('diff(a*x, '), 'diff(expr [, <var>])')
})

test('no hint before the opening bracket', () => {
  assert.equal(shown('diff', 4), undefined)
  assert.equal(shown('diff (x)', 5), undefined)
})

test('no hint for text that is not a command', () => {
  assert.equal(shown('x + 1'), undefined)
})

test('no hint after the closing bracket', () => {
  assert.equal(shown('diff(x)'), undefined)
})

test('the caret just before the closing bracket is still inside it', () => {
  assert.equal(shown('diff(x)', 6), 'diff(<expr> [, var])')
})

test('an unclosed bracket still shows its hint while typing', () => {
  assert.equal(shown('diff(x, x'), 'diff(expr [, <var>])')
})

test('a caret moved back into the first argument moves the highlight back', () => {
  assert.equal(shown('diff(x, y)', 5), 'diff(<expr> [, var])')
  assert.equal(shown('diff(x, y)', 8), 'diff(expr [, <var>])')
  assert.equal(shown('diff(x, y)', 10), undefined)
})

test('a comma inside a bracket does not start another argument', () => {
  assert.equal(shown('diff(f(a, b)'), 'diff(<expr> [, var])')
  assert.equal(shown('diff(f(a, b), '), 'diff(expr [, <var>])')
})

test('a comma inside a string does not start another argument', () => {
  assert.equal(shown('diff("a,b"'), 'diff(<expr> [, var])')
  assert.equal(shown('diff("a,b", '), 'diff(expr [, <var>])')
})

test('no hint inside a string', () => {
  assert.equal(shown('diff("ab'), undefined)
})

test('no hint inside a comment of the call', () => {
  assert.equal(shown('diff(x, y # note'), undefined)
})

test('a nested bracket inside an argument keeps the enclosing hint', () => {
  assert.equal(shown('diff((x+1)*(y, '), 'diff(<expr> [, var])')
})

test('the innermost command with the caret in its brackets gives the hint', () => {
  assert.equal(
    shown('diff(integrate(x, '),
    'integrate(expr [, <var>]) or integrate(expr, [<var>,] a, b)',
  )
})

test('after a nested command closes, the enclosing command gives the hint', () => {
  assert.equal(shown('diff(integrate(x), '), 'diff(expr [, <var>])')
})

test('a user function with the command name gets no hint', () => {
  assert.equal(shown('diff(', 5, { diff: 'diff(a) = a^2' }), undefined)
})

test('diff of a list gets no hint, since it is math.js diff', () => {
  assert.equal(shown('diff([1, 2], '), undefined)
})

test('integrate with nothing typed offers both forms with the expression highlighted', () => {
  assert.equal(shown('integrate('), 'integrate(<expr> [, var]) or integrate(<expr>, [var,] a, b)')
})

test('integrate with a variable slot offers both forms with the variable highlighted', () => {
  assert.equal(
    shown('integrate(x, '),
    'integrate(expr [, <var>]) or integrate(expr, [<var>,] a, b)',
  )
})

test('integrate with a name typed as the second argument still offers both forms', () => {
  assert.equal(
    shown('integrate(x, x'),
    'integrate(expr [, <var>]) or integrate(expr, [<var>,] a, b)',
  )
})

test('integrate with a number as the second argument shows only the definite form', () => {
  assert.equal(shown('integrate(x, 0'), 'integrate(expr, <a>, b)')
})

test('integrate with three arguments, the second not a name, highlights the upper bound', () => {
  assert.equal(shown('integrate(x, 0, '), 'integrate(expr, a, <b>)')
})

test('integrate with four arguments takes the variable as the second', () => {
  assert.equal(shown('integrate(x, x, 0, 1'), 'integrate(expr, [var,] a, <b>)')
  assert.equal(shown('integrate(x, x, 0, '), 'integrate(expr, [var,] a, <b>)')
})

test('integrate with an open bracket, three arguments and a name second takes the variable form', () => {
  assert.equal(shown('integrate(x^2, x, 0'), 'integrate(expr, [var,] <a>, b)')
})

test('a closed integrate with three arguments and a name second keeps the definite form', () => {
  assert.equal(shown('integrate(x^2, x, 0)', 19), 'integrate(expr, a, <b>)')
})

test('a constant as the second argument of integrate is not the variable', () => {
  for (const constant of ['pi', 'e', 'i', 'Infinity', 'inf']) {
    assert.equal(shown(`integrate(x, ${constant}`), 'integrate(expr, <a>, b)', constant)
  }
})

test('integrate past its last argument highlights nothing', () => {
  assert.equal(shown('integrate(x, x, 0, 1, '), 'integrate(expr, [var,] a, b)')
})

test('limit with a name or nothing as the second argument offers the optional variable', () => {
  assert.equal(shown('limit(x, '), 'limit(expr, [<var>,] point)')
  assert.equal(shown('limit(x, x'), 'limit(expr, [<var>,] point)')
})

test('a closed limit with two arguments takes no variable', () => {
  assert.equal(shown('limit(x, x)', 10), 'limit(expr, <point>)')
})

test('a constant as the point of limit is not the variable', () => {
  assert.equal(shown('limit(x, pi'), 'limit(expr, <point>)')
})

test('limit with a number as the second argument highlights the point', () => {
  assert.equal(shown('limit(x, 0'), 'limit(expr, <point>)')
})

test('limit with three arguments takes the variable as the second', () => {
  assert.equal(shown('limit(x, x, '), 'limit(expr, var, <point>)')
  assert.equal(shown('limit(x, 0, '), 'limit(expr, var, <point>)')
})

test('solve highlights the equation, then the variable', () => {
  assert.equal(shown('solve('), 'solve(<lhs = rhs> [, var])')
  assert.equal(shown('solve(x = 2, '), 'solve(lhs = rhs [, <var>])')
})

test('an argument past the last one of the command highlights nothing', () => {
  assert.equal(shown('diff(x, x, '), 'diff(expr [, var])')
})

test('a closed command before the caret does not hide the hint of the open one', () => {
  assert.equal(
    shown('diff(x, y) + integrate(a, '),
    'integrate(expr [, <var>]) or integrate(expr, [<var>,] a, b)',
  )
})

test('a caret outside the text gives no hint', () => {
  assert.equal(shown('diff(', 9), undefined)
  assert.equal(shown('diff(', -1), undefined)
})

test('factor and expand show their one argument as the signature', () => {
  assert.equal(shown('factor('), 'factor(<expr>)')
  assert.equal(shown('expand(x+1)', 9), 'expand(<expr>)')
})
