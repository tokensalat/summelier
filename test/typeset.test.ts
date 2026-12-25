import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parse } from '../src/math.ts'
import { parsesTex } from '../src/tex.ts'
import { markRadianHeads, storedTex, typeset } from '../src/typeset.ts'

// spaces are dropped, since they differ between the typesetter and what reads the same
const compact = (tex: string) => tex.replace(/\s+/g, '')
const texOf = (input: string, names: readonly string[] = []) =>
  compact(typeset(parse(input), new Set(names)))

test('a number times a name joins with nothing', () => {
  assert.equal(texOf('2x'), '2x')
})

test('a number times a parenthesis joins with nothing', () => {
  assert.equal(texOf('2(x+1)'), '2\\left(x+1\\right)')
})

test('a number times a unit is separated by a thin space', () => {
  assert.equal(texOf('2 km'), '2\\,\\mathrm{km}')
})

test('two names are separated by a thin space', () => {
  assert.equal(texOf('x y'), 'x\\,y')
})

test('a division drops the parentheses around its numerator and denominator', () => {
  assert.equal(texOf('(x+1)/(x-1)'), '\\frac{x+1}{x-1}')
})

test('a power keeps the parentheses around its base', () => {
  assert.equal(texOf('(x+1)^2'), '{\\left(x+1\\right)}^{2}')
})

test('a power drops the parentheses around its exponent', () => {
  assert.equal(texOf('x^(2+1)'), '{x}^{2+1}')
})

test('typed brackets around a number stay', () => {
  assert.equal(texOf('(5)'), '\\left(5\\right)')
})

test('a multi-letter variable is italic', () => {
  assert.equal(texOf('speed', ['speed']), '\\mathit{speed}')
})

test('a name that is not a variable keeps the default typesetting', () => {
  assert.equal(texOf('speed'), 'speed')
})

test('a unit written with @ stays upright, without its @', () => {
  assert.equal(texOf('3 @b'), '3\\,\\mathrm{b}')
})

test('a bare letter is italic and joins its number, even when it is a unit letter', () => {
  assert.equal(texOf('3 b'), '3b')
})

test('a unit name that is a variable is italic', () => {
  assert.equal(texOf('2/b', ['b']), '\\frac{2}{b}')
})

test('a multi-letter unit name that is a variable is italic as a whole', () => {
  assert.equal(texOf('km', ['km']), '\\mathit{km}')
})

test('a parameter named like a unit is italic', () => {
  assert.equal(texOf('t^2', ['t']), '{t}^{2}')
})

test('a symbol keeps a space before it, so no command runs into its name', () => {
  assert.equal(typeset(parse('2*x'), new Set()), '2\\cdot x')
})

test('auto drops the parentheses a division does not need', () => {
  assert.equal(compact(typeset(parse('(x+1)/(x-1)'), new Set(), 'auto')), '\\frac{x+1}{x-1}')
})

test('auto keeps the parentheses a power base needs', () => {
  assert.equal(compact(typeset(parse('(x+1)^2'), new Set(), 'auto')), '{\\left(x+1\\right)}^{2}')
})

test('auto keeps the brackets a bracketed factor of an implicit product needs', () => {
  assert.equal(
    compact(typeset(parse('(a+1)(a-1) km'), new Set(), 'auto')),
    '\\left(a+1\\right)\\,\\left(a-1\\right)\\,\\mathrm{km}',
  )
})

test('a number times a longer name is separated by a thin space', () => {
  assert.equal(texOf('2 speed', ['speed']), '2\\,\\mathit{speed}')
})

test('a product of unknown names is separated by a middle dot', () => {
  assert.equal(
    texOf('32 * Bit * Byte', ['Bit', 'Byte']),
    '32\\cdot\\mathit{Bit}\\cdot\\mathit{Byte}',
  )
})

test('a unit raised to a power is separated from its number by a thin space', () => {
  assert.equal(texOf('2 km^2'), '2\\,{\\mathrm{km}}^{2}')
  assert.equal(texOf('3 @b^2'), '3\\,{\\mathrm{b}}^{2}')
})

test('a variable raised to a power still joins the number before it', () => {
  assert.equal(texOf('2 x^2', ['x']), '2{x}^{2}')
})

test('a stored definition keeps its unit names upright', () => {
  assert.equal(compact(storedTex('s', '5 @b')), 's=5\\,\\mathrm{b}')
})

test('a stored function italicises only its parameters', () => {
  assert.equal(
    compact(storedTex('f', 'f(t)=2 t km')),
    '\\mathrm{f}\\left(t\\right)=2t\\,\\mathrm{km}',
  )
})

test('every typeset form parses with KaTeX', () => {
  for (const input of [
    '2x',
    '2(x+1)',
    '2 km',
    'x y',
    '3 b',
    '(x+1)/(x-1)',
    '(x+1)^2',
    'x^(2+1)',
    '(5)',
    'speed*time',
    'foo_bar/2',
    'x1^2',
  ]) {
    assert.ok(parsesTex(typeset(parse(input), new Set(['b', 't']))), input)
    assert.ok(parsesTex(typeset(parse(input), new Set(), 'auto')), input)
  }
})

test('a degree function is typeset with a degree subscript', () => {
  assert.equal(texOf('sin_deg(x)'), '\\sin_{\\mathrm{deg}}\\left(x\\right)')
  assert.equal(texOf('cos_deg(30)'), '\\cos_{\\mathrm{deg}}\\left(30\\right)')
})

test('an inverse degree function is typeset with a power of -1 and the degree subscript', () => {
  assert.equal(texOf('asin_deg(x)'), '\\sin^{-1}_{\\mathrm{deg}}\\left(x\\right)')
  assert.equal(texOf('atan_deg(1)'), '\\tan^{-1}_{\\mathrm{deg}}\\left(1\\right)')
})

test('every degree function typesets to TeX that parses', () => {
  const names = [
    'sin_deg',
    'cos_deg',
    'tan_deg',
    'sec_deg',
    'csc_deg',
    'cot_deg',
    'asin_deg',
    'acos_deg',
    'atan_deg',
  ]
  for (const name of [...names, 'asec_deg', 'acsc_deg', 'acot_deg']) {
    assert.ok(parsesTex(typeset(parse(`${name}(x)`), new Set())), name)
  }
  assert.ok(parsesTex(typeset(parse('atan2_deg(y, x)'), new Set())))
})

test('a radian trigonometric name keeps its own typesetting', () => {
  assert.equal(texOf('sin(x)'), '\\sin\\left(x\\right)')
})

test('a radian name is written as its radian function with the rad subscript', () => {
  assert.equal(texOf('sin_rad(x)'), '\\sin_{\\mathrm{rad}}\\left(x\\right)')
  assert.equal(texOf('asin_rad(0.5)'), '\\sin^{-1}_{\\mathrm{rad}}\\left(0.5\\right)')
})

test('a radian callback is marked with its rad subscript as a function name', () => {
  assert.equal(
    markRadianHeads(String.raw`\mathrm{map}\left(y, sin\right)`, [true]),
    String.raw`\mathrm{map}\left(y, \mathrm{sin}_{\mathrm{rad}}\right)`,
  )
})

test('an unmarked callback keeps its tex', () => {
  assert.equal(
    markRadianHeads(String.raw`\mathrm{map}\left(y, sin\right)`, [false]),
    String.raw`\mathrm{map}\left(y, sin\right)`,
  )
})

test('a radian callback and a radian call each get a mark in order', () => {
  assert.equal(
    markRadianHeads(String.raw`\mathrm{map}\left(y, sin\right)+\sin\left( y\right)`, [true, true]),
    String.raw`\mathrm{map}\left(y, \mathrm{sin}_{\mathrm{rad}}\right)+\sin_{\mathrm{rad}}\left( y\right)`,
  )
})

test('a radian callback named by its inverse is marked with its rad subscript as a function name', () => {
  assert.equal(
    markRadianHeads(String.raw`\mathrm{map}\left(y, asin\right)`, [true]),
    String.raw`\mathrm{map}\left(y, \mathrm{asin}_{\mathrm{rad}}\right)`,
  )
})
