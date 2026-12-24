import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate, typesetInput } from '../src/engine.ts'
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
  assert.equal(preview('= 4', {}), null)
})

test('a trailing equals sign shows the typeset left side, the equals sign and an empty box, with no result', () => {
  for (const [input, inputTex] of [
    ['a=', 'a = \\square'],
    ['a = ', 'a = \\square'],
    ['x^2 =', '{ x}^{2} = \\square'],
    ['f(x) =', 'f(x) = \\square'],
  ]) {
    assert.deepEqual(
      preview(input, {}),
      { inputTex, numeric: '', symbolic: '', symbolicTex: '' },
      input,
    )
  }
})

test('an input with no left side, a second equals sign, or a comparison shows nothing', () => {
  for (const input of [
    '=',
    'a ==',
    'a !=',
    'a <=',
    'a >=',
    'a = b =',
    'a = =',
    'a= =1',
    '(1+ =',
    '1; a=',
  ]) {
    assert.equal(preview(input, {}), null, input)
  }
})

test('a trailing equals sign shows the left side as it looks with a right side, then an empty box', () => {
  assert.equal(preview('f(x) =', {})?.inputTex, 'f(x) = \\square')
  for (const left of ['pi', 'x_1', '[1, 2]']) {
    assert.equal(
      preview(`${left}=`, {})?.inputTex,
      typesetInput(`${left} =1`).replace(/1$/, '\\square'),
      left,
    )
  }
})

test('a trailing equals sign on an input over 200 characters shows nothing', () => {
  assert.equal(preview(`${'1+'.repeat(100)}1=`, {}), null)
})

test('an incomplete expression shows nothing', () => {
  assert.equal(preview('sqrt(', {}), null)
  assert.equal(preview('(1+2', {}), null)
})

test('an incomplete definition shows nothing', () => {
  assert.equal(preview('f(x) = x^', {}), null)
})

test('a result that contains an error shows nothing', () => {
  assert.equal(preview('x(x+1)', {}), null)
})

test('a result that only repeats the input shows its typeset input with no result', () => {
  for (const input of [
    'x^2',
    'x^2+1',
    '(x+1)^2',
    'x^2 - 5x + 6',
    '(x+1)',
    '10 km/h',
    '60 kg',
    '-5',
  ]) {
    assert.deepEqual(
      preview(input, {}),
      { inputTex: calculate(input, {}).inputTex, numeric: '', symbolic: '', symbolicTex: '' },
      input,
    )
  }
})

test('a bare number shows nothing', () => {
  for (const input of ['2', '12', '1e3']) {
    assert.equal(preview(input, {}), null, input)
  }
})

test('a bare unknown name shows nothing', () => {
  assert.equal(preview('x', {}), null)
  assert.equal(preview('y', {}), null)
})

test('a bare name with a value shows the value', () => {
  assert.equal(preview('b', { b: '2' })?.numeric, '2')
  assert.equal(preview('ans', { ans: '5' })?.numeric, '5')
  assert.equal(preview('pi', {})?.numeric, '3.141592653589793')
})

test('a number then a unit or name not yet known shows nothing', () => {
  assert.equal(preview('2 x', {}), null)
  assert.equal(preview('60 k', {}), null)
  assert.equal(preview('100 usd', {}), null)
  assert.equal(preview('60 mp', {}), null)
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
