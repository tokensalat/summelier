import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate } from '../src/engine.ts'

for (const input of [
  'ones(-1)',
  'identity(0)',
  'factorial(-1)',
  'combinations(2,3)',
  'nthRoot(-8,0)',
]) {
  test(`${input}, a call math.js refuses, is an error and not an unevaluated echo`, () => {
    assert.throws(() => calculate(input, {}), Error)
  })
}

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

test('text in a percent calculation is refused with the calculator message, not math.js text', () => {
  assert.throws(() => calculate('20% of "abc" + 80', {}), {
    message: 'Text and true or false are not values here',
  })
})

test('a refused call beside a free name is an error, not an echo', () => {
  assert.throws(() => calculate('x + ones(-1)', {}), /must be positive integers/)
})

test('a name math.js will not read, such as __proto__, stays a symbolic free name', () => {
  const { symbolic, numeric } = calculate('__proto__', {})
  assert.equal(numeric, '')
  assert.notEqual(symbolic, '')
})
