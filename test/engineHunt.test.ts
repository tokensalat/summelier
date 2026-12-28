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
  test(`${input}, a call math.js refuses, is an error and not an unevaluated echo`, async () => {
    await assert.rejects(async () => await calculate(input, {}), Error)
  })
}

test(
  'a function that calls one defined in terms of it is refused',
  {
    todo: 'only the written body is checked for self-reference, so w(x) = g(x) with g(x) = w(x) is accepted and w(1) overflows the stack',
  },
  async () => {
    const { define } = await calculate('g(x) = w(x)', {})
    await assert.rejects(
      async () => await calculate('w(x) = g(x)', { g: define?.expr ?? '' }),
      /defined in terms of itself/,
    )
  },
)

test(
  'an empty list result shows as []',
  {
    todo: 'formatValue joins a plain empty array into an empty string, so size(5) shows no value',
  },
  async () => {
    assert.equal((await calculate('size(5)', {})).numeric, '[]')
  },
)

test('text in a percent calculation is refused with the calculator message, not math.js text', async () => {
  await assert.rejects(async () => await calculate('20% of "abc" + 80', {}), {
    message: 'Text and true or false are not values here',
  })
})

test('a refused call beside a free name is an error, not an echo', async () => {
  await assert.rejects(async () => await calculate('x + ones(-1)', {}), /must be positive integers/)
})

test('a name math.js will not read, such as __proto__, stays a symbolic free name', async () => {
  const { symbolic, numeric } = await calculate('__proto__', {})
  assert.equal(numeric, '')
  assert.notEqual(symbolic, '')
})

test('fraction of a constant keeps its value, as the division it reads as', async () => {
  assert.equal(
    (await calculate('fraction(pi,2)', {})).numeric,
    (await calculate('(pi)/(2)', {})).numeric,
  )
})

test('fraction inside sin keeps its value', async () => {
  assert.equal(
    (await calculate('sin(fraction(1,3))', {})).numeric,
    (await calculate('sin(1/3)', {})).numeric,
  )
})

test('bignumber beside pi keeps its value', async () => {
  assert.equal(
    (await calculate('bignumber(2)*pi', {})).numeric,
    (await calculate('2*pi', {})).numeric,
  )
})

test('a stored function of fraction gives its value when called', async () => {
  const { define } = await calculate('h(t)=fraction(t,2)', {})
  assert.equal((await calculate('h(3)', { h: define?.expr ?? '' })).numeric, '3/2')
})

test('a complex power in the wrong place is refused with the real-number hint, not for a matrix', async () => {
  await assert.rejects(
    async () => await calculate('2^[1,2]', {}),
    (e: Error) => !/complex/.test(e.message) && !/real numbers/.test(e.message),
  )
})

test('a property read on a matrix is an error, as math.js refuses it', async () => {
  await assert.rejects(
    async () => await calculate('[1,2].x', {}),
    /This input is not supported here/,
  )
})

test('gcd with one argument says an argument is missing', async () => {
  await assert.rejects(async () => await calculate('gcd(3)', {}), /is missing an argument/)
})

test('and with one argument says an argument is missing, not a JavaScript error', async () => {
  await assert.rejects(async () => await calculate('and(1/2)', {}), /is missing an argument/)
})

test('a call with a free name that CE does not know stays as written under simplify', async () => {
  assert.equal((await calculate('simplify(foo(x))', {})).symbolic, 'foo(x)')
})
