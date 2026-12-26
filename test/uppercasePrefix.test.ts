import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertyRuns, propertySeed } from './propertyOptions.ts'
import { calculate, typesetInput } from '../src/engine.ts'
import { effectiveSource, plan } from '../src/graph.ts'
import { parse } from '../src/math.ts'
import { readPrefixes } from '../src/prefix.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261228)
const RUNS = propertyRuns(300)

type AppError = Error & { hint?: string }

const same = (upper: string, lower: string, vars: Record<string, string> = {}) => {
  assert.deepEqual(calculate(upper, vars), calculate(lower, vars), upper)
  assert.equal(typesetInput(upper, vars), typesetInput(lower, vars), upper)
}

test('an uppercase 0X or 0O prefix reads as the lowercase one', () => {
  assert.equal(calculate('0XFF', {}).numeric, '255')
  assert.equal(calculate('0O17', {}).numeric, '15')
  assert.equal(calculate('0XFF+1', {}).numeric, '256')
  assert.equal(calculate('0X0F+1', {}).numeric, '16')
})

test('an uppercase 0B before a digit reads as 0b', () => {
  assert.equal(calculate('0B101', {}).numeric, '5')
  assert.equal(calculate('1+0B11', {}).numeric, '4')
})

test('an uppercase prefix reads in definitions, equations, matrices and calls', () => {
  const { define } = calculate('f(x) = x+0XF', {})
  assert.ok(define)
  assert.equal(calculate('f(1)', { [define.name]: define.expr }).numeric, '16')
  same('f(x) = x+0XF', 'f(x) = x+0xF')
  same('a = 0B101', 'a = 0b101')
  same('x+0XF = 16', 'x+0xF = 16')
  same('[0XF, 0O7; 0B1, 0XA]', '[0xF, 0o7; 0b1, 0xA]')
  same('sin(0XF)', 'sin(0xF)')
  same('hex(0XFF)', 'hex(0xff)')
  same('0XF % of 200', '0xF % of 200')
  same('0XF # 0XFF', '0xF # 0XFF')
  assert.equal(
    calculate('sin(0XF)', {}, false, 'deg').numeric,
    calculate('sin(0xF)', {}, false, 'deg').numeric,
  )
})

test('an uppercase prefix with bad or missing digits is an error with a hint', () => {
  for (const input of ['0XG', '0X', '0O', '1+0X', '0O8', '0B2', '0B12', '0XffI8', '0X1ffi8']) {
    for (const run of [() => calculate(input, {}), () => typesetInput(input, {})]) {
      assert.throws(run, (e: AppError) => !!e.hint, input)
    }
  }
  assert.throws(
    () => calculate('0B1.1i8', {}),
    (e: AppError) => !!e.hint,
  )
  assert.equal(typesetInput('0B1.1i8', {}), typesetInput('0b1.1i8', {}))
})

test('a curve typed for the graph reads an uppercase prefix', () => {
  for (const [src, atZero] of [
    ['x+0XF', 15],
    ['x+0B101', 5],
    ['x+0O17', 15],
  ] as const) {
    for (const angle of ['rad', 'deg'] as const) {
      assert.equal(plan(effectiveSource({ src }, angle), {}).at(0, {}), atZero, src)
    }
  }
})

test('text that is not an uppercase prefix reads as before', () => {
  for (const [input, symbolic] of [
    ['0B', '0'],
    ['0 B', '0'],
    ['1 kB + 0B', '1 kB + 0 B'],
    ['0B to b', '0 B to b'],
    ['0Bytes', '0'],
    ['0 XFF', '0'],
    ['x0XF', 'x0XF'],
    ['a0B1', 'a0B1'],
    ['10XFF', '10 * XFF'],
    ['0.0XF', '0'],
  ]) {
    assert.equal(calculate(input, {}).symbolic, symbolic, input)
  }
  assert.equal(calculate('0xff # 0XFF', {}).numeric, '255')
})

test('an uppercase prefix is not read after an exponent sign or in a name', () => {
  assert.equal(calculate('1e-0X', { X: '4', x: '9' }).numeric, '4')
  assert.equal(calculate('1.e-0X', { X: '4', x: '9' }).numeric, '4')
  assert.equal(calculate('.5e-0X', { X: '4', x: '9' }).numeric, '2')
  assert.equal(calculate('1e+0B1', { B1: '7', b1: '200' }).numeric, '7')
  assert.equal(calculate('1e-0XF', { XF: '3', xF: '100' }).numeric, '3')
  assert.equal(calculate('a$0XF', {}).symbolic, 'a$0XF')
  assert.equal(calculate('$0XF', {}).symbolic, '$0XF')
  assert.equal(calculate('0x1E-0XF', {}).numeric, '15')
  assert.equal(calculate('0X1E-0XF', {}).numeric, '15')
  assert.equal(calculate('a1e-0XF', { a1e: '20' }).numeric, '5')
})

test('a base literal with a radix point reads its fraction in its own base', () => {
  assert.equal(calculate('0X1.8', {}).numeric, '1.5')
  assert.equal(calculate('0X1.1E-0XF', {}).numeric, '-13.8828125')
  assert.equal(calculate('0X1.1e+0B1', {}).numeric, '2.1171875')
  same('0X1.1E-0XF', '0x1.1e-0xF')
  same('0X1.1e+0B1', '0x1.1e+0b1')
})

test('a name with a letter-like math symbol keeps an uppercase prefix inside the name', () => {
  assert.equal(calculate('\u21180XF', { '\u21180XF': '3', '\u21180xF': '100' }).numeric, '3')
  assert.equal(calculate('\u21400XF', { '\u21400XF': '3', '\u21400xF': '100' }).numeric, '3')
})

test('a name made of math.js name characters keeps an uppercase prefix inside it', () => {
  assert.equal(
    calculate('\u{1D715}0XF', { '\u{1D715}0XF': '3', '\u{1D715}0xF': '100' }).numeric,
    '3',
  )
  assert.throws(() => calculate('2 @0XF', {}), { message: '@0XF is not a unit' })
  assert.equal(calculate('\u00D70XF', { '\u00D70XF': '3', '\u00D70xF': '100' }).numeric, '3')
})

test('no code point math.js reads as a name character is rewritten before 0XF', () => {
  for (let codePoint = 0; codePoint <= 0x1ffff; codePoint++) {
    if (codePoint >= 0xd800 && codePoint <= 0xdfff) continue
    const character = String.fromCodePoint(codePoint)
    const isNameCharacter =
      character.length === 1
        ? parse.isAlpha(character, '', '')
        : parse.isAlpha(character[0], '', character[1])
    if (!isNameCharacter) continue
    const typed = `${character}0XF`
    assert.equal(readPrefixes(typed).text, typed, codePoint.toString(16))
  }
})

const DIGITS = {
  '0X': /^[0-9a-fA-F]{1,3}$/,
  '0O': /^[0-7]{1,3}$/,
  '0B': /^[01]{1,3}$/,
} as const
const baseLiteral = fc
  .constantFrom('0X', '0O', '0B')
  .chain((prefix) =>
    fc.tuple(
      fc.constant(prefix),
      fc.stringMatching(DIGITS[prefix]),
      fc.option(fc.stringMatching(DIGITS[prefix]), { nil: undefined }),
    ),
  )
  .map(([prefix, whole, fraction]) =>
    fraction === undefined ? `${prefix}${whole}` : `${prefix}${whole}.${fraction}`,
  )
const exponentLikeTail = fc.constantFrom(
  '',
  'e-0XF',
  'E+0B1',
  'e+0B1',
  'E-0XF',
  '-0XF',
  '+0B1',
  '*0O7',
)
const radixWord = fc
  .tuple(baseLiteral, exponentLikeTail)
  .map(([literal, tail]) => `${literal}${tail}`)

type Outcome = { value: unknown } | { failed: { hint: boolean; pos: unknown } }

const outcome = (run: () => unknown): Outcome => {
  try {
    return { value: run() }
  } catch (error) {
    const { hint, pos } = error as { hint?: unknown; pos?: unknown }
    return { failed: { hint: hint !== undefined, pos } }
  }
}

test('a base literal with a radix point and an exponent-like tail reads as its lowercase form', () => {
  fc.assert(
    fc.property(radixWord, (upper) => {
      const lower = upper.toLowerCase()
      assert.deepEqual(
        outcome(() => calculate(upper, {})),
        outcome(() => calculate(lower, {})),
        upper,
      )
      assert.deepEqual(
        outcome(() => typesetInput(upper, {})),
        outcome(() => typesetInput(lower, {})),
        upper,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
