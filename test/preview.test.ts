import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate } from '../src/engine.ts'
import { preview } from '../src/preview.ts'

test('an empty input shows nothing', () => {
  assert.equal(preview('', {}), null)
  assert.equal(preview('   ', {}), null)
})

test('a valid expression shows its typeset input with its exact result and value', () => {
  assert.deepEqual(preview('2+3', {}), {
    inputTex: '2+3',
    numeric: '5',
    symbolic: '5',
    symbolicTex: '5',
  })
})

test('an expression with no numeric value shows its exact result without a value', () => {
  const shown = preview('x+x', {})
  assert.equal(shown?.symbolicTex, '2x')
  assert.equal(shown?.numeric, '')
})

test('a result with a value shows the value beside the exact result', () => {
  const shown = preview('1/4', {})
  assert.equal(shown?.symbolicTex, '\\frac{1}{4}')
  assert.equal(shown?.numeric, '0.25')
})

test('a stored variable is used for its value', () => {
  assert.equal(preview('a*2', { a: '4' })?.numeric, '8')
})

test('ans is used as the last result', () => {
  assert.equal(preview('ans*2', { ans: '4' })?.numeric, '8')
})

test('previewing leaves the variables as they were', () => {
  const vars = { a: '4' }
  preview('a*2', vars)
  assert.deepEqual(vars, { a: '4' })
})

test('the typeset input is the input tex that Enter stores', () => {
  for (const input of ['2+3', '1/4', 'x+x', 'a = 1', 'f(x) = x^2', 'x^2 = 4']) {
    assert.equal(preview(input, {})?.inputTex, calculate(input, {}).inputTex, input)
  }
})

test('two statements show nothing', () => {
  assert.equal(preview('1+1; 2+2', {}), null)
  assert.equal(preview('1+1\n2+2', {}), null)
})

test('a definition shows its typeset input and no value', () => {
  assert.deepEqual(preview('a = 1', {}), {
    inputTex: 'a = 1',
    numeric: '',
    symbolic: '',
    symbolicTex: '',
  })
})

test('a function definition shows its typeset input and no value', () => {
  assert.deepEqual(preview('f(x) = x^2', {}), {
    inputTex: 'f(x) = { x}^{2}',
    numeric: '',
    symbolic: '',
    symbolicTex: '',
  })
})

test('an equation shows its typeset input and no value, without being solved', () => {
  assert.deepEqual(preview('x^2 = 4', {}), {
    inputTex: '{ x}^{2} = 4',
    numeric: '',
    symbolic: '',
    symbolicTex: '',
  })
})

test('an equation calculate cannot solve still shows its typeset input', () => {
  const shown = preview('x+y = 2', {})
  assert.ok(shown?.inputTex)
  assert.equal(shown?.symbolicTex, '')
})

test('an equation with nothing on one side shows nothing', () => {
  assert.equal(preview('x^2 =', {}), null)
  assert.equal(preview('= 4', {}), null)
})

test('an incomplete expression shows nothing', () => {
  assert.equal(preview('sqrt(', {}), null)
  assert.equal(preview('(1+2', {}), null)
})

test('an incomplete definition shows nothing', () => {
  assert.equal(preview('f(x) = x^', {}), null)
})

test('a result equal to the input shows nothing', () => {
  assert.equal(preview('(x+1)', {}), null)
  assert.equal(preview('x(x+1)', {}), null)
})

test('a bare number or name shows nothing', () => {
  for (const input of ['2', '12', '1e3', 'x', 'pi', 'ans']) {
    assert.equal(preview(input, {}), null, input)
  }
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
  assert.equal(preview(longest, {})?.numeric, '100')
})

test('a half-typed exponent shows nothing', () => {
  assert.equal(preview('2e', {}), null)
  assert.equal(preview('1.5e', {}), null)
  assert.equal(preview('1.e', {}), null)
  assert.equal(preview('2e-', {}), null)
  assert.equal(preview('2e+', {}), null)
})

test('a complete exponent in an expression is previewed', () => {
  assert.equal(preview('2e3*4', {})?.numeric, '8000')
})

test('a call to a random function shows its typeset input but no value', () => {
  for (const input of ['random()', 'randomInt(1, 6)', 'pickRandom([1, 2])', '2*random()']) {
    const shown = preview(input, {})
    assert.ok(shown?.inputTex, input)
    assert.equal(shown.numeric, '', input)
    assert.equal(shown.symbolicTex, '', input)
  }
})

test('a result that only echoes an unknown unit shows nothing', () => {
  assert.equal(preview('60 mp', {}), null)
  assert.equal(preview('20 de', {}), null)
  assert.equal(preview('100 usd', {}), null)
})
