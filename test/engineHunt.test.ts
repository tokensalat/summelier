import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate } from '../src/engine.ts'

test(
  'a call math.js refuses is an error, not an unevaluated echo',
  {
    todo: 'describe swallows every evaluation error, so ones(-1) shows its own text with no value and no error',
  },
  () => {
    assert.throws(() => calculate('ones(-1)', {}))
  },
)

test(
  'a function that calls one defined in terms of it is refused',
  {
    todo: 'only the written body is checked for self-reference, so w(x) = g(x) with g(x) = w(x) is accepted and w(1) overflows the stack',
  },
  () => {
    const { define } = calculate('g(x) = w(x)', {})
    assert.throws(
      () => calculate('w(x) = g(x)', { g: define?.expr ?? '' }),
      /defined in terms of itself/,
    )
  },
)

test(
  'an empty list result shows as []',
  {
    todo: 'formatValue joins a plain empty array into an empty string, so size(5) shows no value',
  },
  () => {
    assert.equal(calculate('size(5)', {}).numeric, '[]')
  },
)
