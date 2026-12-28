import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate } from '../src/engine.ts'
import { typedText } from '../src/percent.ts'

const text = (input: string, vars = {}) => typedText(input, vars).text

test('a name right before a bracket reads as a product when the name is a value', () => {
  assert.equal(text('a(a-1)', { a: '3' }), 'a*(a-1)')
})

test('a name right before a bracket reads as a product when the bracket also uses the name', () => {
  assert.equal(text('x(x+1)'), 'x*(x+1)')
  assert.equal(text('x(x)^2'), 'x*(x)^2')
  assert.equal(text('x2(x2+1)'), 'x2*(x2+1)')
})

test('a number before a name before a bracket reads as a product of all three', () => {
  assert.equal(text('2x(x+1)'), '2x*(x+1)')
})

test('a name in the bracket of a call to another name is read as a product too', () => {
  assert.equal(text('solve(x(x-1)=0, x)'), 'solve(x*(x-1)=0, x)')
})

test('a unit or a constant right before a bracket reads as a product', () => {
  assert.equal(text('cm(2)'), 'cm*(2)')
  assert.equal(text('pi(2)'), 'pi*(2)')
  assert.equal(text('e(2)'), 'e*(2)')
  assert.equal(text('@m(2)'), '@m*(2)')
  assert.equal(text('10e(2)'), '10e*(2)')
})

test('a name glued into a longer name is read whole, so ax(x) keeps ax as the call', () => {
  assert.equal(text('ax(x)'), 'ax(x)')
})

test('an unknown name called with one argument stays a call', () => {
  assert.equal(text('f(5)'), 'f(5)')
  assert.equal(text('f(x)'), 'f(x)')
})

test('an unknown name is a value once the input uses it as a plain name', () => {
  assert.equal(text('f(5) + f'), 'f*(5) + f')
})

test('a bracket with more than one argument, or none, stays a call', () => {
  assert.equal(text('x(x,2)+x'), 'x(x,2)+x')
  assert.equal(text('x()+x', { x: '1' }), 'x()+x')
  assert.equal(text('x([1,2])', { x: '1' }), 'x*([1,2])')
})

test('a math.js, Compute Engine or command name before a bracket stays a call', () => {
  assert.equal(text('sqrt(sqrt)'), 'sqrt(sqrt)')
  assert.equal(text('ln(ln+1)'), 'ln(ln+1)')
  assert.equal(text('diff(diff)'), 'diff(diff)')
})

test('a user function name before a bracket stays a call', () => {
  assert.equal(text('g(g)', { g: 'g(x) = x^2' }), 'g(g)')
})

test('a function head keeps defining a function, even when its name is a defined value', () => {
  assert.equal(text('y(x) = 2', { y: '3' }), 'y(x) = 2')
  assert.equal(text('1; y(x) = 2', { y: '3' }), '1; y(x) = 2')
  assert.equal(text('1\ny(x) = 2', { y: '3' }), '1\ny(x) = 2')
})

test('a function defined in the input is not a value where its name is used plainly', () => {
  assert.equal(text('y(x) = 2; y(3) + y'), 'y(x) = 2; y(3) + y')
})

test('a parameter of a function definition is a value in its body', () => {
  assert.equal(text('f(x) = x(x+1)', { x: '' }), 'f(x) = x*(x+1)')
})

test('a percent word inside the bracket is read as well', () => {
  assert.equal(text('x(20% of 80)', { x: '2' }), 'x*(20/100 * 80)')
})

test('a name in a string or a comment is left alone', () => {
  assert.equal(text('"ab"+x(x)'), '"ab"+x*(x)')
  assert.equal(text('x(x+1) # a(a)'), 'x*(x+1) # a(a)')
})

test('a position after an inserted product maps back to the typed input', () => {
  const typed = typedText('x(x+)', {})
  assert.equal(typed.text, 'x*(x+)')
  assert.equal(typed.inputPos(1), 1)
  assert.equal(typed.inputPos(5), 4)
})

test('an error after an inserted product points at the typed input', async () => {
  await assert.rejects(async () => await calculate('x(x+)', {}), { pos: 4 })
})

test('the product of a name and a bracket gives the value of the explicit product', async () => {
  assert.equal((await calculate('a(a-1)', { a: '3' })).numeric, '6')
  assert.equal((await calculate('2x(x+1)', { x: '2' })).numeric, '12')
  assert.equal((await calculate('x(x)^2', { x: '3' })).numeric, '27')
})

test('a conversion word before a bracket is no product, as in(mm) and to(mm) read', () => {
  assert.equal(text('2.54 cm in (inch)'), '2.54 cm in (inch)')
  assert.equal(text('5 cm in(mm)'), '5 cm in(mm)')
  assert.equal(text('5 cm to(mm)'), '5 cm to(mm)')
  assert.equal(text('7 mod(3)'), '7 mod(3)')
})

test('a defined value keeps its product where Compute Engine also names a function', async () => {
  assert.equal(text('N(N-1)', { N: '5' }), 'N*(N-1)')
  assert.equal(text('D(D-1)', { D: '5' }), 'D*(D-1)')
  assert.equal((await calculate('N(N-1)', { N: '5' })).numeric, '20')
  assert.equal((await calculate('D(D-1)', { D: '5' })).numeric, '20')
})

test('a math.js function keeps its call even where a value of that name is defined', () => {
  assert.equal(text('sqrt(sqrt)', { sqrt: '2' }), 'sqrt(sqrt)')
})

test('a name used only as a parameter of a definition head is no plain use', () => {
  assert.equal(text('f(x) = 2; x(3)'), 'f(x) = 2; x(3)')
  assert.equal(text('f(x) = x(x+1)'), 'f(x) = x*(x+1)')
})
