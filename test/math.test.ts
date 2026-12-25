import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Matrix, Unit } from 'mathjs'
import { evaluate, parse } from '../src/math.ts'
import { formatUnit, formatValue, isSingleLetterUnit, numberText, unitNameOf } from '../src/math.ts'

test('@ may start a name, so 3 @m parses as a product of 3 and the metre', () => {
  assert.equal(parse('3 @m').toString(), '3 @m')
  assert.equal(parse('10 km/@h').toString(), '10 km / @h')
})

test('a bare single letter is never a unit: evaluating it has no value', () => {
  assert.throws(() => evaluate('3*m'), /Undefined symbol m/)
  assert.throws(() => evaluate('5 cm in m'), /Undefined symbol m/)
})

test('@m evaluates to the metre, and a bare letter stays free beside it', () => {
  assert.equal(formatUnit(evaluate('3 @m') as Unit), '3 @m')
  assert.throws(() => evaluate('3 @m + 2a'), /Undefined symbol a/)
})

test('multi-letter units and the constants e, i and pi are unchanged', () => {
  assert.equal(formatUnit(evaluate('5 cm') as Unit), '5 cm')
  assert.equal(evaluate('e'), Math.E)
  assert.equal(evaluate('pi'), Math.PI)
  assert.equal(evaluate('i').toString(), 'i')
})

test('a single-letter unit name is one letter with no prefix', () => {
  assert.equal(isSingleLetterUnit('m'), true)
  assert.equal(isSingleLetterUnit('cm'), false)
  assert.equal(isSingleLetterUnit('e'), false)
  assert.equal(isSingleLetterUnit('i'), false)
})

test('@ names a single-letter unit, and a longer unit names itself', () => {
  assert.equal(unitNameOf('@m'), 'm')
  assert.equal(unitNameOf('@h'), 'h')
  assert.equal(unitNameOf('cm'), 'cm')
  assert.equal(unitNameOf('min'), 'min')
})

test('a bare single letter and @ on a non-unit name name no unit', () => {
  assert.equal(unitNameOf('m'), undefined)
  assert.equal(unitNameOf('x'), undefined)
  assert.equal(unitNameOf('@cm'), undefined)
  assert.equal(unitNameOf('@x'), undefined)
  assert.equal(unitNameOf('@'), undefined)
})

test('a unit is written with @ on its single letters, so it reads back as the same unit', () => {
  assert.equal(formatUnit(evaluate('3 @m/@s^2') as Unit), '3 @m / @s^2')
  assert.equal(formatUnit(evaluate('90 cm to @m') as Unit), '0.9 @m')
  const written = formatUnit(evaluate('3 @m/@s^2') as Unit)
  assert.equal(formatUnit(evaluate(written) as Unit), written)
})

test('a matrix of units writes @ on each single-letter unit, in brackets as math.js does', () => {
  assert.equal(formatValue(evaluate('[1 @m, 2 @m]')), '[1 @m, 2 @m]')
  assert.equal(formatValue(evaluate('[[1 @m], [2 cm]]')), '[[1 @m], [2 cm]]')
})

test('a math.js record prints its fields in braces, each as math.js writes it', () => {
  assert.equal(
    formatValue(evaluate('lup([[1,2],[3,4]])')),
    '{L: [[1, 0], [0.33333333333333, 1]], U: [[3, 4], [0, 0.66666666666667]], p: [1, 0]}',
  )
})

test('a record printed by formatValue evaluates back to the same text', () => {
  const text = formatValue(evaluate('lup([[1,2],[3,4]])'))
  assert.equal(formatValue(evaluate(text)), text)
})

test('a plain list of records is bracketed, so its text reads back as input', () => {
  const text = formatValue(evaluate('eigs([2,1;1,2]).eigenvectors'))
  assert.ok(text.startsWith('[{value: 1, vector: ['), text)
  assert.ok(text.endsWith('}]'), text)
  assert.equal(formatValue(evaluate(text)), text)
})

test('a record key that is not a plain name is quoted, so it reads back', () => {
  const text = formatValue(evaluate('{"a b": 1, c: 2}'))
  assert.equal(text, '{"a b": 1, c: 2}')
  assert.equal(formatValue(evaluate(text)), text)
})

test('a string field of a record is quoted, so it reads back as text', () => {
  const text = formatValue(evaluate('{name: "John"}'))
  assert.equal(text, '{name: "John"}')
  assert.equal(formatValue(evaluate(text)), text)
})

test('a string inside a list of records is quoted, so it reads back as text', () => {
  assert.equal(formatValue(evaluate('[{name: "John"}]')), '[{name: "John"}]')
})

test('a string inside a matrix is quoted, so it reads back as text', () => {
  const text = formatValue(evaluate('["a", "b"; "c", "d"]'))
  assert.equal(text, '[["a", "b"], ["c", "d"]]')
  assert.equal(formatValue(evaluate(text)), text)
})

test('a top-level string prints without quotes, as String prints it', () => {
  assert.equal(formatValue(evaluate('"abc"')), 'abc')
})

test('a plain list joins its items with commas, as String does', () => {
  assert.equal(formatValue(evaluate('size([1,2;3,4])')), '2,2')
})

test('a plain number or text is printed as String prints it', () => {
  assert.equal(formatValue(2.5), '2.5')
  assert.equal(formatValue(evaluate('2 + 3i')), '2 + 3i')
})

test('a number is rounded to the significant digits asked for, with no trailing zeros', () => {
  assert.equal(numberText(0.30000000000000004, 14), '0.3')
  assert.equal(numberText(3.3000000000000003, 12), '3.3')
  assert.equal(numberText(Math.SQRT2, 14), '1.4142135623731')
  assert.equal(numberText(1.1428571428571428, 12), '1.14285714286')
  assert.equal(numberText(-2.5000000000000004, 12), '-2.5')
})

test('a number too large for its digits keeps its magnitude in exponent form, with no zeros taken off it', () => {
  assert.equal(numberText(2 ** 100, 14), '1.2676506002282e+30')
  assert.equal(numberText(Number('7.257415615307998e306'), 12), '7.25741561531e+306')
  assert.equal(numberText(115985864521422180000, 12), '1.15985864521e+20')
  assert.equal(numberText(12345678901234.75, 14), '1.2345678901235e+13')
})

test('a number below the point keeps its exponent, as in 1.2e-7', () => {
  assert.equal(numberText(4.500000000000001e-12, 12), '4.5e-12')
  assert.equal(numberText(1.2e-7, 12), '1.2e-7')
  assert.equal(numberText(-1.2e-7, 12), '-1.2e-7')
})

test('a number with a point and fewer integer digits than its digits keeps a decimal', () => {
  assert.equal(numberText(1234567890123.75, 14), '1234567890123.8')
})

test('an integer is exact and kept whole, and so is a value its digits do not change', () => {
  assert.equal(numberText(9007199254740991, 12), '9007199254740991')
  assert.equal(numberText(12345678901230, 14), '12345678901230')
  assert.equal(numberText(0, 12), '0')
  assert.equal(numberText(1.5e20, 14), '150000000000000000000')
  assert.equal(numberText(1e21, 12), '1e+21')
})

test('a value to be shown rounds its decimals wherever they are: lists, matrices, units and complex numbers', () => {
  assert.equal(formatValue(evaluate('[0.1+0.2, 1]')), '[0.3, 1]')
  assert.equal(formatValue(evaluate('(0.1+0.2) @m')), '0.3 @m')
  assert.equal(formatValue(evaluate('5 km/@h in @m/@s')), '1.3888888888889 @m / @s')
  assert.equal(formatValue(evaluate('(-8)^(1/3)')), '1 + 1.7320508075689i')
})

test('a complex value rounds its real and imaginary parts apart, so a small imaginary part stays', () => {
  assert.equal(formatValue(evaluate('1e14 + 0.3i')), '100000000000000 + 0.3i')
  assert.equal(formatValue(evaluate('[1e14+0.3i, 2]')), '[100000000000000 + 0.3i, 2]')
})

test('degree functions take degrees: a plain number is read as degrees', () => {
  assert.equal(formatValue(evaluate('sin_deg(30)')), '0.5')
  assert.equal(formatValue(evaluate('cos_deg(60)')), '0.5')
  assert.equal(formatValue(evaluate('tan_deg(45)')), '1')
  assert.equal(formatValue(evaluate('csc_deg(30)')), '2')
  assert.equal(formatValue(evaluate('sec_deg(60)')), '2')
  assert.equal(formatValue(evaluate('cot_deg(45)')), '1')
})

test('an angle unit given to a degree function is respected', () => {
  assert.equal(formatValue(evaluate('sin_deg(30 deg)')), '0.5')
  assert.ok(Math.abs(Number(evaluate('sin_deg(pi rad)'))) < 1e-12)
})

test('inverse degree functions return a plain number of degrees', () => {
  assert.equal(formatValue(evaluate('asin_deg(0.5)')), '30')
  assert.equal(formatValue(evaluate('acos_deg(0.5)')), '60')
  assert.equal(formatValue(evaluate('atan_deg(1)')), '45')
  assert.equal(formatValue(evaluate('acsc_deg(2)')), '30')
  assert.equal(formatValue(evaluate('asec_deg(2)')), '60')
  assert.equal(formatValue(evaluate('acot_deg(1)')), '45')
})

test('atan2_deg returns the angle of a point in degrees', () => {
  assert.equal(formatValue(evaluate('atan2_deg(1, 1)')), '45')
  assert.equal(formatValue(evaluate('atan2_deg(-1, -1)')), '-135')
})

test('degree functions accept complex numbers', () => {
  const value = evaluate('sin_deg(1i)') as { re: number; im: number }
  assert.ok(Math.abs(value.re) < 1e-12)
  assert.ok(Math.abs(value.im - Math.sinh(Math.PI / 180)) < 1e-12)
})

test('degree functions evaluate when compiled, as a graph does', () => {
  assert.ok(Math.abs(parse('sin_deg(x)').compile().evaluate({ x: 30 }) - 0.5) < 1e-12)
})

test('a degree function refuses the wrong number of arguments, as math.js does', () => {
  assert.throws(() => evaluate('sin_deg(1, 2)'), /Too many arguments in function sin_deg/)
  assert.throws(() => evaluate('sin_deg()'), /Too few arguments in function sin_deg/)
  assert.throws(() => evaluate('atan2_deg(1)'), /Too few arguments in function atan2_deg/)
})

test('an inverse degree function at its limits gives its angle in degrees', () => {
  assert.equal(formatValue(evaluate('acot_deg(0)')), '90')
  assert.equal(formatValue(evaluate('asec_deg(1)')), '0')
})

test('a fraction is written as n/d, and a whole fraction as its integer', () => {
  assert.equal(formatValue(evaluate('fraction(1,3)')), '1/3')
  assert.equal(formatValue(evaluate('fraction(-7,3)')), '-7/3')
  assert.equal(formatValue(evaluate('fraction(6,3)')), '2')
})

test('fractions inside a matrix, a list and a record are written as n/d', () => {
  assert.equal(formatValue(evaluate('[fraction(1,3), 2]')), '[1/3, 2]')
  assert.equal(formatValue([evaluate('fraction(1,3)'), evaluate('fraction(2)')]), '1/3,2')
  assert.equal(formatValue(evaluate('{a: fraction(1,3)}')), '{a: 1/3}')
})

test('a BigNumber that is not whole is rounded to RESULT_DIGITS digits, with no trailing zeros', () => {
  assert.equal(formatValue(evaluate('bignumber(2)/bignumber(3)')), '0.66666666666667')
  assert.equal(formatValue(evaluate('bignumber(1)/bignumber(3)*bignumber(3)')), '1')
  assert.equal(formatValue(evaluate("bignumber('1.5000000000000001')")), '1.5')
})

test('a BigNumber that is whole is kept exactly, as String writes it', () => {
  assert.equal(formatValue(evaluate("bignumber('12345678901234567890')")), '12345678901234567890')
})

test('a BigNumber rounded to a whole number of RESULT_DIGITS integer digits is written in exponent form', () => {
  assert.equal(formatValue(evaluate("bignumber('100000000000000.3')")), '1e+14')
})

test('a BigNumber below the point keeps its exponent, as in 1.2e-7', () => {
  assert.equal(formatValue(evaluate("bignumber('0.00000012')")), '1.2e-7')
})

test('a whole fraction with a unit prints as a whole number with its unit', () => {
  assert.equal(formatUnit(evaluate('fraction(2) cm') as Unit), '2 cm')
  assert.equal(formatValue(evaluate('[fraction(4) cm]')), '[4 cm]')
  assert.equal(formatUnit(evaluate('fraction(0) cm') as Unit), '0 @m')
})

test('a fraction with a unit keeps its fraction, as 1/3 cm and 1/3 cm / @s', () => {
  assert.equal(formatUnit(evaluate('fraction(1,3) cm') as Unit), '1/3 cm')
  assert.equal(formatUnit(evaluate('fraction(1,3) cm / (1 @s)') as Unit), '1/3 cm / @s')
})

test('a fraction printed by formatValue evaluates back to the same value', () => {
  for (const input of ['fraction(1,3)', 'fraction(-7,3)']) {
    const back = evaluate(formatValue(evaluate(input)))
    assert.equal(Number(back), Number(evaluate(input)), input)
  }
})

test('a list of fractions printed by formatValue evaluates back to the same values', () => {
  const back = evaluate(formatValue(evaluate('[fraction(1,3), 2]'))) as Matrix
  assert.deepEqual(back.toArray(), [1 / 3, 2])
})

test('a rounded big number and a whole fraction with a unit evaluate back to the same text', () => {
  for (const input of ['bignumber(2)/bignumber(3)', 'fraction(2) cm']) {
    const text = formatValue(evaluate(input))
    assert.equal(formatValue(evaluate(text)), text, input)
  }
})

test('eigs of a big number matrix gives its values to 14 significant digits', () => {
  assert.equal(
    formatValue(evaluate('eigs(bignumber([[2,1],[1,3]])).values')),
    '[1.3819660112501, 3.6180339887499]',
  )
})

test('eigs of a non-symmetric matrix gives the same eigenvectors on every call', () => {
  const first = formatValue(evaluate('eigs([1,2;3,4])'))
  for (let call = 0; call < 10; call++) {
    assert.equal(formatValue(evaluate('eigs([1,2;3,4])')), first)
  }
})

test('eigs leaves Math.random as it was, also when it throws', () => {
  const original = Math.random
  evaluate('eigs([1,2;3,4])')
  assert.equal(Math.random, original)
  assert.throws(() => evaluate('eigs([1,2,3])'), /Matrix must be square/)
  assert.equal(Math.random, original)
})

test('eigs of a complex non-symmetric matrix gives the same eigenvectors on every call', () => {
  const input = 'eigs([1+2i,1+1i,0+2i;1+2i,2+1i,2+0i;0+0i,0+1i,3+0i])'
  const first = formatValue(evaluate(input))
  for (let call = 0; call < 10; call++) {
    assert.equal(formatValue(evaluate(input)), first)
  }
})
