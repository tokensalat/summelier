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

const same = async (upper: string, lower: string, vars: Record<string, string> = {}) => {
  assert.deepEqual(await calculate(upper, vars), await calculate(lower, vars), upper)
  assert.equal(typesetInput(upper, vars), typesetInput(lower, vars), upper)
}

test('an uppercase 0X or 0O prefix reads as the lowercase one', async () => {
  assert.equal((await calculate('0XFF', {})).numeric, '255')
  assert.equal((await calculate('0O17', {})).numeric, '15')
  assert.equal((await calculate('0XFF+1', {})).numeric, '256')
  assert.equal((await calculate('0X0F+1', {})).numeric, '16')
})

test('an uppercase 0B before a digit reads as 0b', async () => {
  assert.equal((await calculate('0B101', {})).numeric, '5')
  assert.equal((await calculate('1+0B11', {})).numeric, '4')
})

test('an uppercase prefix reads in definitions, equations, matrices and calls', async () => {
  const { define } = await calculate('f(x) = x+0XF', {})
  assert.ok(define)
  assert.equal((await calculate('f(1)', { [define.name]: define.expr })).numeric, '16')
  await same('f(x) = x+0XF', 'f(x) = x+0xF')
  await same('a = 0B101', 'a = 0b101')
  await same('x+0XF = 16', 'x+0xF = 16')
  await same('[0XF, 0O7; 0B1, 0XA]', '[0xF, 0o7; 0b1, 0xA]')
  await same('sin(0XF)', 'sin(0xF)')
  await same('hex(0XFF)', 'hex(0xff)')
  await same('0XF % of 200', '0xF % of 200')
  await same('0XF # 0XFF', '0xF # 0XFF')
  assert.equal(
    (await calculate('sin(0XF)', {}, false, 'deg')).numeric,
    (await calculate('sin(0xF)', {}, false, 'deg')).numeric,
  )
})

test('an uppercase prefix with bad or missing digits is an error with a hint', async () => {
  for (const input of ['0XG', '0X', '0O', '1+0X', '0O8', '0B2', '0B12', '0XffI8', '0X1ffi8']) {
    for (const run of [async () => await calculate(input, {}), () => typesetInput(input, {})]) {
      await assert.rejects(
        async () => await run(),
        (e: AppError) => !!e.hint,
        input,
      )
    }
  }
  await assert.rejects(
    async () => await calculate('0B1.1i8', {}),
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

test('text that is not an uppercase prefix reads as before', async () => {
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
    assert.equal((await calculate(input, {})).symbolic, symbolic, input)
  }
  assert.equal((await calculate('0xff # 0XFF', {})).numeric, '255')
})

test('an uppercase prefix is not read after an exponent sign or in a name', async () => {
  assert.equal((await calculate('1e-0X', { X: '4', x: '9' })).numeric, '4')
  assert.equal((await calculate('1.e-0X', { X: '4', x: '9' })).numeric, '4')
  assert.equal((await calculate('.5e-0X', { X: '4', x: '9' })).numeric, '2')
  assert.equal((await calculate('1e+0B1', { B1: '7', b1: '200' })).numeric, '7')
  assert.equal((await calculate('1e-0XF', { XF: '3', xF: '100' })).numeric, '3')
  assert.equal((await calculate('a$0XF', {})).symbolic, 'a$0XF')
  assert.equal((await calculate('$0XF', {})).symbolic, '$0XF')
  assert.equal((await calculate('0x1E-0XF', {})).numeric, '15')
  assert.equal((await calculate('0X1E-0XF', {})).numeric, '15')
  assert.equal((await calculate('a1e-0XF', { a1e: '20' })).numeric, '5')
})

test('a base literal with a radix point reads its fraction in its own base', async () => {
  assert.equal((await calculate('0X1.8', {})).numeric, '1.5')
  assert.equal((await calculate('0X1.1E-0XF', {})).numeric, '-13.8828125')
  assert.equal((await calculate('0X1.1e+0B1', {})).numeric, '2.1171875')
  await same('0X1.1E-0XF', '0x1.1e-0xF')
  await same('0X1.1e+0B1', '0x1.1e+0b1')
})

test('a name with a letter-like math symbol keeps an uppercase prefix inside the name', async () => {
  assert.equal(
    (await calculate('\u21180XF', { '\u21180XF': '3', '\u21180xF': '100' })).numeric,
    '3',
  )
  assert.equal(
    (await calculate('\u21400XF', { '\u21400XF': '3', '\u21400xF': '100' })).numeric,
    '3',
  )
})

test('a name made of math.js name characters keeps an uppercase prefix inside it', async () => {
  assert.equal(
    (await calculate('\u{1D715}0XF', { '\u{1D715}0XF': '3', '\u{1D715}0xF': '100' })).numeric,
    '3',
  )
  await assert.rejects(async () => await calculate('2 @0XF', {}), { message: '@0XF is not a unit' })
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

const outcome = async (run: () => unknown): Promise<Outcome> => {
  try {
    return { value: await run() }
  } catch (error) {
    const { hint, pos } = error as { hint?: unknown; pos?: unknown }
    return { failed: { hint: hint !== undefined, pos } }
  }
}

test('a base literal with a radix point and an exponent-like tail reads as its lowercase form', async () => {
  await fc.assert(
    fc.asyncProperty(radixWord, async (upper) => {
      const lower = upper.toLowerCase()
      assert.deepEqual(
        await outcome(async () => await calculate(upper, {})),
        await outcome(async () => await calculate(lower, {})),
        upper,
      )
      assert.deepEqual(
        await outcome(() => typesetInput(upper, {})),
        await outcome(() => typesetInput(lower, {})),
        upper,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
