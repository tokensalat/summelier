import assert from 'node:assert/strict'
import { test } from 'node:test'
import { preview } from '../src/preview.ts'

test('an empty input shows nothing', () => {
  assert.equal(preview('', {}), null)
  assert.equal(preview('   ', {}), null)
})

test('a valid expression shows its numeric value as text', () => {
  assert.deepEqual(preview('2+3', {}), { text: '5' })
})

test('an expression with no numeric value shows its formula as tex', () => {
  assert.deepEqual(preview('x+x', {}), { tex: '2x' })
})

test('a stored variable is used for its value', () => {
  assert.deepEqual(preview('a*2', { a: '4' }), { text: '8' })
})

test('ans is used as the last result', () => {
  assert.deepEqual(preview('ans*2', { ans: '4' }), { text: '8' })
})

test('previewing leaves the variables as they were', () => {
  const vars = { a: '4' }
  preview('a*2', vars)
  assert.deepEqual(vars, { a: '4' })
})

test('two statements show nothing', () => {
  assert.equal(preview('1+1; 2+2', {}), null)
  assert.equal(preview('1+1\n2+2', {}), null)
})

test('a definition or an equation shows nothing', () => {
  assert.equal(preview('x = 2', {}), null)
  assert.equal(preview('x+1 = 3', {}), null)
})

test('an incomplete expression shows nothing', () => {
  assert.equal(preview('sqrt(', {}), null)
  assert.equal(preview('(1+2', {}), null)
})

test('a result equal to the input shows nothing', () => {
  assert.equal(preview('2', {}), null)
  assert.equal(preview('12', {}), null)
  assert.equal(preview('x', {}), null)
})

test('a result equal to the input ignoring spaces and * shows nothing', () => {
  assert.equal(preview('10 km/h', {}), null)
  assert.equal(preview('2 x', {}), null)
})

test('a half-typed function name shows nothing', () => {
  assert.equal(preview('sq', {}), null)
  assert.equal(preview('si', {}), null)
})

test('a bare function name shows nothing', () => {
  assert.equal(preview('sqrt', {}), null)
  assert.equal(preview('sin', {}), null)
})

test('an input longer than 200 characters shows nothing', () => {
  const long = `${'1+'.repeat(100)}1`
  assert.equal(long.length, 201)
  assert.equal(preview(long, {}), null)
})

test('an input of 200 characters is still previewed', () => {
  const longest = `${'1+'.repeat(99)}1`
  assert.equal(longest.length, 199)
  assert.deepEqual(preview(longest, {}), { text: '100' })
})

test('a half-typed exponent shows nothing', () => {
  assert.equal(preview('2e', {}), null)
  assert.equal(preview('1.5e', {}), null)
  assert.equal(preview('1.e', {}), null)
  assert.equal(preview('2e-', {}), null)
  assert.equal(preview('2e+', {}), null)
})

test('a complete exponent is previewed', () => {
  assert.deepEqual(preview('1e3', {}), { text: '1000' })
})

test('a call to a random function shows nothing, since each preview would differ', () => {
  assert.equal(preview('random()', {}), null)
  assert.equal(preview('randomInt(1, 6)', {}), null)
  assert.equal(preview('pickRandom([1, 2])', {}), null)
  assert.equal(preview('2*random()', {}), null)
})

test('a result that contains an error shows nothing', () => {
  assert.equal(preview('x(x+1)', {}), null)
})

test('a result that only echoes an unknown unit shows nothing', () => {
  assert.equal(preview('60 mp', {}), null)
  assert.equal(preview('20 de', {}), null)
  assert.equal(preview('100 usd', {}), null)
})

test('a result that only drops outer brackets shows nothing', () => {
  assert.equal(preview('(x+1)', {}), null)
})
