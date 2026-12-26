import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ComputeEngine } from '@cortex-js/compute-engine'
import { parse } from '../src/math.ts'
import { toMathJson } from '../src/mathjson.ts'

const ce = new ComputeEngine()

const toJson = (source: string) => toMathJson(parse(source))

const boxed = (source: string) => ce.expr(toJson(source), { form: 'raw' })

test('numbers stay numbers', () => {
  assert.equal(toJson('2'), 2)
  assert.equal(toJson('0.5'), 0.5)
})

test('math.js constants map to their MathJSON names', () => {
  assert.equal(toJson('pi'), 'Pi')
  assert.equal(toJson('e'), 'ExponentialE')
  assert.equal(toJson('i'), 'ImaginaryUnit')
})

test('other symbols pass through by name', () => {
  assert.equal(toJson('x'), 'x')
})

test('string literals are rejected', () => {
  assert.throws(() => toJson('"abc"'), /string/i)
})

test('binary arithmetic maps to named operators', () => {
  assert.deepEqual(toJson('2+4'), ['Add', 2, 4])
  assert.deepEqual(toJson('2-4'), ['Subtract', 2, 4])
  assert.deepEqual(toJson('2*4'), ['Multiply', 2, 4])
  assert.deepEqual(toJson('2/4'), ['Divide', 2, 4])
  assert.deepEqual(toJson('x^2'), ['Power', 'x', 2])
  assert.deepEqual(toJson('x mod 2'), ['Mod', 'x', 2])
})

test('unary minus and factorial map to named operators', () => {
  assert.deepEqual(toJson('-x'), ['Negate', 'x'])
  assert.deepEqual(toJson('3!'), ['Factorial', 3])
})

test('implicit multiplication of symbols maps to Multiply', () => {
  assert.deepEqual(toJson('2x^2'), ['Multiply', 2, ['Power', 'x', 2]])
})

test('parentheses are unwrapped', () => {
  assert.deepEqual(toJson('(1+2)*3'), ['Multiply', ['Add', 1, 2], 3])
})

test('known functions map to MathJSON heads', () => {
  assert.deepEqual(toJson('sin(pi/6)'), ['Sin', ['Divide', 'Pi', 6]])
  assert.deepEqual(toJson('cos(x)'), ['Cos', 'x'])
  assert.deepEqual(toJson('tan(x)'), ['Tan', 'x'])
  assert.deepEqual(toJson('asin(x)'), ['Arcsin', 'x'])
  assert.deepEqual(toJson('acos(x)'), ['Arccos', 'x'])
  assert.deepEqual(toJson('atan(x)'), ['Arctan', 'x'])
  assert.deepEqual(toJson('sqrt(2)'), ['Sqrt', 2])
  assert.deepEqual(toJson('exp(x)'), ['Exp', 'x'])
  assert.deepEqual(toJson('abs(x)'), ['Abs', 'x'])
  assert.deepEqual(toJson('min(1,2)'), ['Min', 1, 2])
  assert.deepEqual(toJson('max(1,2)'), ['Max', 1, 2])
  assert.deepEqual(toJson('floor(x)'), ['Floor', 'x'])
  assert.deepEqual(toJson('ceil(x)'), ['Ceil', 'x'])
})

test('hyperbolic, reciprocal, sign and inverse hyperbolic names map to Compute Engine forms', () => {
  assert.deepEqual(toJson('sinh(x)'), ['Sinh', 'x'])
  assert.deepEqual(toJson('cosh(x)'), ['Cosh', 'x'])
  assert.deepEqual(toJson('tanh(x)'), ['Tanh', 'x'])
  assert.deepEqual(toJson('sec(x)'), ['Divide', 1, ['Cos', 'x']])
  assert.deepEqual(toJson('csc(x)'), ['Divide', 1, ['Sin', 'x']])
  assert.deepEqual(toJson('cot(x)'), ['Divide', 1, ['Tan', 'x']])
  assert.deepEqual(toJson('sign(x)'), ['Sign', 'x'])
  assert.deepEqual(toJson('asinh(x)'), ['Arsinh', 'x'])
})

test('cbrt is a cube root and hypot chains two-argument hypots', () => {
  assert.deepEqual(toJson('cbrt(x)'), ['Root', 'x', 3])
  assert.deepEqual(toJson('hypot(x, y)'), ['Hypot', 'x', 'y'])
  assert.deepEqual(toJson('hypot(x, y, z)'), ['Hypot', ['Hypot', 'x', 'y'], 'z'])
})

test('a cube root of a negative number is its real cube root, as math.js reads it', () => {
  assert.equal(boxed('cbrt(-8)').N().re, -2)
})

test('hypot of three numbers is their Euclidean length', () => {
  assert.equal(boxed('hypot(3, 4, 12)').N().re, 13)
})

test('log is natural log with one argument and a base with two', () => {
  assert.deepEqual(toJson('log(x)'), ['Ln', 'x'])
  assert.deepEqual(toJson('log(x,2)'), ['Log', 'x', 2])
})

test('log10 is a base 10 logarithm', () => {
  assert.deepEqual(toJson('log10(x)'), ['Log', 'x', 10])
})

test('unknown function names become user function applications', () => {
  assert.deepEqual(toJson('f(3)'), ['f', 3])
})

test('matrices map to nested Lists', () => {
  assert.deepEqual(toJson('[1,2;3,4]'), ['List', ['List', 1, 2], ['List', 3, 4]])
  assert.deepEqual(toJson('[1,2,3]'), ['List', 1, 2, 3])
})

test('a number followed by a unit is a Quantity', () => {
  assert.deepEqual(toJson('5 km'), ['Quantity', 5, 'km'])
})

test('a sum of quantities keeps each quantity', () => {
  assert.deepEqual(toJson('5 km + 2 @m'), ['Add', ['Quantity', 5, 'km'], ['Quantity', 2, 'm']])
})

test('a compound unit is a unit expression inside a Quantity', () => {
  assert.deepEqual(toJson('3 (@m/@s)'), ['Quantity', 3, ['Divide', 'm', 's']])
})

test('to converts a quantity into the named unit', () => {
  assert.deepEqual(toJson('5 cm to @m'), ['UnitConvert', ['Quantity', 5, 'cm'], 'm'])
})

test('assignments are out of scope', () => {
  assert.throws(() => toJson('a = 2'), /AssignmentNode/)
  assert.throws(() => toJson('f(x) = x'), /FunctionAssignmentNode/)
})

test('unknown node types throw a clear error', () => {
  assert.throws(() => toJson('{a: 1}'), /ObjectNode/)
})

test('non-canonical 2+4 keeps Add and evaluates to 6', () => {
  const expression = boxed('2+4')
  assert.deepEqual(expression.json, ['Add', 2, 4])
  assert.equal(expression.evaluate().json, 6)
})

test('2x^2 boxes to its Multiply shape', () => {
  assert.deepEqual(boxed('2x^2').json, ['Multiply', 2, ['Power', 'x', 2]])
})

test('sqrt(2)*3 numerically evaluates to about 4.2426', () => {
  const value = boxed('sqrt(2)*3').N().re
  assert.ok(Math.abs(value - 4.2426) < 1e-4, `got ${value}`)
})

test('5 km + 2 m evaluates to 5.002 km', () => {
  assert.deepEqual(boxed('5 km + 2 @m').evaluate().json, ['Quantity', 5.002, 'km'])
})

test('5 cm to m evaluates to 0.05 m', () => {
  assert.deepEqual(boxed('5 cm to @m').evaluate().json, ['Quantity', 0.05, 'm'])
})

test('determinant of a matrix literal evaluates to -2', () => {
  const determinant = ce.expr(['Determinant', toJson('[1,2;3,4]')], { form: 'raw' })
  assert.equal(determinant.evaluate().json, -2)
})

test('sin(pi/6) numerically evaluates to 0.5', () => {
  assert.ok(Math.abs(boxed('sin(pi/6)').N().re - 0.5) < 1e-12)
})

test('solving x^2-4 for x gives the roots 2 and -2', () => {
  const solutions = boxed('x^2-4').solve('x')
  assert.ok(Array.isArray(solutions))
  const roots = solutions.map((root) => Number(root.json)).sort((a, b) => a - b)
  assert.deepEqual(roots, [-2, 2])
})

test('a user function call is kept as a function application', () => {
  assert.deepEqual(boxed('f(3)').json, ['f', 3])
})

test('a number times a unit power is a Quantity of that power', () => {
  assert.deepEqual(toJson('2 @m^2'), ['Quantity', 2, ['Power', 'm', 2]])
})

test('a number over a unit is a Quantity of the quotient', () => {
  assert.deepEqual(toJson('3 @m/@s'), ['Quantity', 3, ['Divide', 'm', 's']])
})

test('a power in a quotient stays inside the Quantity unit', () => {
  assert.deepEqual(toJson('9.8 @m/@s^2'), ['Quantity', 9.8, ['Divide', 'm', ['Power', 's', 2]]])
})

test('a product of units over a power is one Quantity unit', () => {
  assert.deepEqual(toJson('5 kg*@m/@s^2'), [
    'Quantity',
    5,
    ['Divide', ['Multiply', 'kg', 'm'], ['Power', 's', 2]],
  ])
})

test('a unit quotient without a number stays a plain Divide', () => {
  assert.deepEqual(toJson('@m/@s'), ['Divide', 'm', 's'])
})

test('a compound unit is accepted as the target of to', () => {
  assert.deepEqual(toJson('3 @m/@s to km/@h'), [
    'UnitConvert',
    ['Quantity', 3, ['Divide', 'm', 's']],
    ['Divide', 'km', 'h'],
  ])
})

test('3 @m/@s evaluates through CE as a Quantity', () => {
  assert.deepEqual(boxed('3 @m/@s').evaluate().json, ['Quantity', 3, ['Divide', 'm', 's']])
})

test('2 @m^2 evaluates through CE as a Quantity', () => {
  assert.deepEqual(boxed('2 @m^2').evaluate().json, ['Quantity', 2, ['Power', 'm', 2]])
})

test('9.8 @m/@s^2 evaluates through CE as a Quantity', () => {
  assert.deepEqual(boxed('9.8 @m/@s^2').evaluate().json, [
    'Quantity',
    9.8,
    ['Divide', 'm', ['Power', 's', 2]],
  ])
})

test('3 @m/@s converted to km/h evaluates through CE to about 10.8', () => {
  const [, amount] = boxed('3 @m/@s to km/@h').evaluate().json as [string, number]
  assert.ok(Math.abs(amount - 10.8) < 1e-9, `got ${amount}`)
})

test('names the symbolic engine defines are reserved, not passed through', () => {
  assert.throws(() => toJson('Pi'), /reserved/)
  assert.throws(() => toJson('Half'), /reserved/)
})

test('math.js names that the symbolic engine also knows keep their meaning', () => {
  assert.equal(toJson('Infinity'), Infinity)
})

test('operator names of the symbolic engine are plain symbols', () => {
  assert.equal(toJson('N'), 'N')
  assert.equal(toJson('t'), 't')
})

test('a name bound by a function parameter is a symbol, not a unit', () => {
  assert.deepEqual(toMathJson(parse('2t+1'), new Set(['t'])), ['Add', ['Multiply', 2, 't'], 1])
})

test('a bound name does not turn a quotient into a Quantity', () => {
  assert.deepEqual(toMathJson(parse('2 m/s'), new Set(['m'])), [
    'Divide',
    ['Multiply', 2, 'm'],
    's',
  ])
})

test('a real unit beside a bound name is still a Quantity', () => {
  assert.deepEqual(toMathJson(parse('t*5 cm'), new Set(['t'])), [
    'Multiply',
    't',
    ['Quantity', 5, 'cm'],
  ])
})

test('a bound constant name is a symbol, not the constant', () => {
  assert.deepEqual(toMathJson(parse('2i+1'), new Set(['i'])), ['Add', ['Multiply', 2, 'i'], 1])
  assert.deepEqual(toMathJson(parse('e^2'), new Set(['e'])), ['Power', 'e', 2])
})

test('a number times a @ unit is a Quantity, and a bare letter is a plain symbol', () => {
  assert.deepEqual(toJson('3 @m'), ['Quantity', 3, 'm'])
  assert.deepEqual(toJson('3 m'), ['Multiply', 3, 'm'])
})

test('a @ unit converts to the unit it names', () => {
  assert.deepEqual(toJson('5 cm to @m'), ['UnitConvert', ['Quantity', 5, 'cm'], 'm'])
})

const degreesValue = (source: string) => Number(boxed(source).N().toString())

test('a degree function reads its argument in degrees for Compute Engine', () => {
  assert.equal(boxed('sin_deg(30)').simplify().toString(), '1/2')
  assert.equal(boxed('cos_deg(60)').simplify().toString(), '1/2')
  assert.equal(boxed('tan_deg(45)').simplify().toString(), '1')
})

test('an inverse degree function gives its answer in degrees for Compute Engine', () => {
  assert.ok(Math.abs(degreesValue('asin_deg(1/2)') - 30) < 1e-9)
  assert.ok(Math.abs(degreesValue('acos_deg(1/2)') - 60) < 1e-9)
  assert.ok(Math.abs(degreesValue('atan_deg(1)') - 45) < 1e-9)
})

test('the other degree functions convert to their radian forms', () => {
  assert.ok(Math.abs(degreesValue('sec_deg(60)') - 2) < 1e-9)
  assert.ok(Math.abs(degreesValue('csc_deg(30)') - 2) < 1e-9)
  assert.ok(Math.abs(degreesValue('cot_deg(45)') - 1) < 1e-9)
  assert.ok(Math.abs(degreesValue('asec_deg(2)') - 60) < 1e-9)
  assert.ok(Math.abs(degreesValue('acsc_deg(2)') - 30) < 1e-9)
  assert.ok(Math.abs(degreesValue('acot_deg(1)') - 45) < 1e-9)
  assert.ok(Math.abs(degreesValue('atan2_deg(1, 1)') - 45) < 1e-9)
})

test('the radian functions are unchanged for Compute Engine', () => {
  assert.deepEqual(toJson('sin(x)'), ['Sin', 'x'])
})
