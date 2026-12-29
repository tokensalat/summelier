import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate, typesetInput } from '../src/engine.ts'
import { numberText } from '../src/math.ts'
import { isEditOf, owedClosers, preview } from '../src/preview.ts'

// spaces are dropped, since they differ between the typesetter and what reads the same
const shownTex = (input: string) => preview(input, {})?.inputTex.replace(/\s+/g, '')

test('a solution set being typed shows its values typeset, with a box for the one not yet typed', () => {
  assert.equal(shownTex('x in {2, '), 'x\\in\\{2,\\\\square\\}')
  assert.equal(shownTex('x in {2, -2}'), 'x\\in\\{2,\\-2\\}')
})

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

test('an equation with nothing on the left shows an empty box there, with no result', () => {
  assert.equal(shownTex('= 4'), '\\square=4')
  assert.equal(preview('= 4', {})?.numeric, '')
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

test('an input with a second equals sign, or no letter or digit, shows nothing', () => {
  for (const input of ['=', 'a = b =', 'a = =', 'a= =1', '1; a=', '(', '+']) {
    assert.equal(preview(input, {}), null, input)
  }
})

test('a comparison still being typed shows an empty box after its operator, with no result', () => {
  for (const input of ['a ==', 'a !=', 'a <=', 'a >=']) {
    const shown = preview(input, {})
    assert.match(shown?.inputTex ?? '', /\\square$/, input)
    assert.equal(shown?.numeric, '', input)
  }
})

test('an input that is invalid even with empty boxes shows nothing', () => {
  for (const input of ['a = b = 1', ')', '2)']) {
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

test('an incomplete input is typeset with an empty box where the rest is missing', () => {
  const cases: [string, string][] = [
    ['a=b/', 'a=\\frac{b}{\\square}'],
    ['2+', '2+\\square'],
    ['2^', '{2}^{\\square}'],
    ['*2', '\\square\\cdot2'],
    ['sqrt(', '\\sqrt{\\square}'],
    ['f(1,', '\\mathrm{f}\\left(1,\\square\\right)'],
    ['[1,2;', '\\begin{bmatrix}1&2\\\\\\square&\\square\\end{bmatrix}'],
    ['10 km to', '10\\,\\mathrm{km}\\rightarrow\\square'],
    ['x^2 = ', '{x}^{2}=\\square'],
    ['f(x) = x^', 'f(x)={x}^{\\square}'],
  ]
  for (const [input, tex] of cases) {
    assert.equal(shownTex(input), tex, input)
    assert.equal(preview(input, {})?.numeric, '', input)
  }
})

test('a bracket still open is typeset as if closed, with no result', () => {
  assert.deepEqual(preview('(1+2', {}), {
    inputTex: '\\left(1+2\\right)',
    numeric: '',
    symbolic: '',
    symbolicTex: '',
  })
})

test('a result that contains an error shows its typeset input with no result', () => {
  assert.deepEqual(preview('x(x,1)', {}), {
    inputTex: calculate('x(x,1)', {}).inputTex,
    numeric: '',
    symbolic: '',
    symbolicTex: '',
  })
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

test('a bare number shows its typeset input with no result', () => {
  for (const input of ['2', '12', '1e3']) {
    assert.deepEqual(
      preview(input, {}),
      { inputTex: typesetInput(input), numeric: '', symbolic: '', symbolicTex: '' },
      input,
    )
  }
})

test('a bare unknown name shows its typeset input with no result', () => {
  assert.equal(preview('x', {})?.inputTex, typesetInput('x'))
  assert.equal(preview('x', {})?.numeric, '')
  assert.equal(preview('y', {})?.symbolicTex, '')
})

test('a bare name with a value shows the value', () => {
  assert.equal(preview('b', { b: '2' })?.numeric, '2')
  assert.equal(preview('ans', { ans: '5' })?.numeric, '5')
  assert.equal(preview('pi', {})?.numeric, '3.1415926535898')
})

test('a number then a unit or name not yet known shows its typeset input with no result', () => {
  for (const input of ['2 x', '60 k', '100 usd', '60 mp']) {
    assert.deepEqual(
      preview(input, {}),
      { inputTex: typesetInput(input), numeric: '', symbolic: '', symbolicTex: '' },
      input,
    )
  }
})

test('a half-typed function name shows its typeset input with no result', () => {
  for (const input of ['sq', 'si']) {
    assert.equal(preview(input, {})?.inputTex, typesetInput(input), input)
    assert.equal(preview(input, {})?.symbolicTex, '', input)
  }
})

test('a bare function name shows its typeset input with no result', () => {
  for (const input of ['sqrt', 'sin']) {
    assert.equal(preview(input, {})?.inputTex, typesetInput(input), input)
    assert.equal(preview(input, {})?.numeric, '', input)
  }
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

test('a result that only echoes an unknown unit shows its typeset input with no result', () => {
  for (const input of ['60 mp', '20 de', '100 usd']) {
    assert.equal(preview(input, {})?.inputTex, typesetInput(input), input)
    assert.equal(preview(input, {})?.symbolicTex, '', input)
  }
})

test('a comment shows nothing', () => {
  assert.equal(preview('#c', {}), null)
  assert.equal(preview('# a note', {}), null)
})

test('an input KaTeX cannot render shows nothing', () => {
  assert.equal(preview('a[1][', {}), null)
  assert.equal(preview('not true', {}), null)
})

test('a missing operand is boxed, but a stray part shows nothing and nothing typed is changed', () => {
  for (const input of ['1 000', '2..3', '1.2.3', '2 3']) {
    assert.equal(preview(input, {}), null, input)
  }
})

test('an input completed with brackets shows its typeset input with no value', () => {
  for (const input of ['10 % (', '10 % (3', '5% (2+']) {
    const shown = preview(input, {})
    assert.ok(shown, input)
    assert.equal(shown.numeric, '', input)
    assert.equal(shown.symbolicTex, '', input)
  }
  assert.equal(shownTex('10 % (3'), '10\\mod\\left(3\\right)')
  assert.equal(shownTex('5% (2+'), '5\\mod\\left(2+\\square\\right)')
})

test('a complete input with a value still shows it', () => {
  assert.equal(preview('10 % (3)', {})?.numeric, '1')
})

test('brackets inside a string are not counted when closing', () => {
  const input = 'concat("a(","b")'
  assert.equal(preview(input, {})?.inputTex, typesetInput(input))
})

test('a deeply nested unclosed input is not closed past the limit, so it shows nothing', () => {
  assert.equal(preview('sqrt('.repeat(9) + '1', {}), null)
  assert.ok(preview('sqrt('.repeat(8) + '1', {}))
})

test('an edit of the text a preview was made from keeps it, anything else does not', () => {
  assert.equal(isEditOf('2+3', '2+3e'), true)
  assert.equal(isEditOf('2+3e', '2+3'), true)
  assert.equal(isEditOf('2+3', '"hello'), false)
  assert.equal(isEditOf('5*5', `5*5${'x'.repeat(200)}`), false)
})

test('a name the user types is typeset as typed, not as an empty box', () => {
  assert.equal(shownTex('placeholderbox+'), '\\mathit{placeholderbox}+\\square')
  assert.equal(preview('placeholderbox = 1', {})?.inputTex, typesetInput('placeholderbox = 1'))
})

test('a bracket inside a string is not counted, in either quote style or after an escaped quote', () => {
  assert.deepEqual(owedClosers("length('(')"), [])
  assert.deepEqual(owedClosers('length("(")'), [])
  assert.deepEqual(owedClosers('length("a\\"(")'), [])
  assert.deepEqual(owedClosers('length("a\\\\")('), [')'])
})

test('a quote after a value is transpose, so the brackets around it still count', () => {
  assert.deepEqual(owedClosers("(A'"), [')'])
  assert.deepEqual(owedClosers("(A'+(B'"), [')', ')'])
  assert.deepEqual(owedClosers("[1,2]'("), [')'])
  assert.equal(preview("(A'+(B'", {})?.inputTex, typesetInput("(A'+(B'))"))
})

test('a command shows its typeset form and no result, since CAS can be slow while typing', () => {
  assert.deepEqual(preview('diff(x^2)', {}), {
    inputTex: '\\frac{\\mathrm{d}}{\\mathrm{d}x}\\left({ x}^{2}\\right)',
    numeric: '',
    symbolic: '',
    symbolicTex: '',
  })
})

test('a result with e as a constant shows its exact result', () => {
  assert.notEqual(preview('exp(x)', {})?.symbolicTex, '')
})

test('a preview in degree mode reads a trigonometric name in degrees', () => {
  const shown = preview('sin(30)', {}, 'deg')
  assert.equal(shown?.numeric, '0.5')
  assert.match(shown?.inputTex ?? '', /\\sin_\{\\mathrm\{deg\}\}/)
})

test('a preview in radian mode reads a trigonometric name in radians', () => {
  assert.equal(preview('sin(30)', {}, 'rad')?.numeric, numberText(Math.sin(30), 14))
  assert.equal(preview('sin(30)', {})?.numeric, numberText(Math.sin(30), 14))
})

test('preview of simplify shows the plain value of a number with its unit', () => {
  assert.equal(preview('simplify(3 cm)', {})?.symbolic, '3 cm')
})

test('preview of simplify shows the value of a matrix name', () => {
  assert.equal(preview('simplify(M)', { M: '[1,2;3,4]' })?.symbolic, '[[1, 2], [3, 4]]')
})
