import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate, type Vars } from '../src/engine.ts'
import { preview } from '../src/preview.ts'
import { evaluate } from '../src/math.ts'
import type { Angle } from '../src/degrees.ts'

// one fixed seed, so every run generates the same token soup
const SEED = propertySeed(20270101)
const RUNS = propertyRuns(300)
const VARS: Vars = { a: '3', b: '1/2' }

// pieces of calculator input, valid or not, joined in any order: a parse of this soup is allowed to fail,
// but only with an Error that does not show the calculator's own internals
const piece = fc.constantFrom(
  '1',
  '2.5',
  '0',
  '1e-3',
  'x',
  'a',
  'b',
  'pi',
  'ans',
  'i',
  'e',
  'sin',
  'sqrt',
  'to',
  '@m',
  'km',
  'deg',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '+',
  '-',
  '*',
  '/',
  '^',
  '=',
  '==',
  '<',
  '>',
  ',',
  ';',
  '\n',
  '"',
  "'",
  '#',
  '!',
  '%',
  '_',
  '.',
  '@',
  ':',
  '|',
  '~',
  'solve',
  'diff',
  'integrate',
  'simplify',
  'bignumber',
  'fraction',
  'mod',
  'and',
  ' ',
  '1 km',
  'x = ',
  'f(x) = ',
  'lim',
)
// known leaks, each with a todo test below; the soup leaves these inputs out until they are fixed:
// an empty call such as sqrt() or e() shows the internal Error(missing) or Error(ErrorCode) text;
// mod or % with a name that may be complex (any input with an i) shows the Error(ErrorCode) text;
// a bar | shows NaN, as in km|to
const isKnownLeak = (input: string) =>
  input.includes('()') || input.includes('|') || (/mod|%/.test(input) && input.includes('i'))
const soup = fc
  .array(piece, { minLength: 1, maxLength: 12 })
  .map((pieces) => pieces.join(''))
  .filter((input) => !isKnownLeak(input))
const angle = fc.constantFrom<Angle>('rad', 'deg')

// text the calculator must never show: JavaScript's own rendering of a value or a failure
const INTERNAL = ['Error(', '[object', 'undefined', 'NaN', 'function (', '=> {']
const leaked = (text: string | undefined) => INTERNAL.find((word) => (text ?? '').includes(word))

test('calculate of any token soup throws only an Error with no internal text, and shows none', () => {
  fc.assert(
    fc.property(soup, angle, (input, mode) => {
      try {
        const { symbolic, numeric } = calculate(input, VARS, false, mode)
        assert.equal(
          leaked(symbolic) ?? leaked(numeric),
          undefined,
          `${JSON.stringify(input)}: ${symbolic} | ${numeric}`,
        )
      } catch (e) {
        assert.ok(e instanceof Error, `non-Error thrown for ${JSON.stringify(input)}: ${String(e)}`)
        assert.equal(leaked(e.message), undefined, `${JSON.stringify(input)}: ${e.message}`)
      }
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('preview of any token soup throws only an Error and shows no internal text', () => {
  fc.assert(
    fc.property(soup, angle, (input, mode) => {
      try {
        const shown = preview(input, VARS, mode)
        if (shown === null) return
        assert.equal(
          leaked(shown.symbolic) ?? leaked(shown.numeric),
          undefined,
          `${JSON.stringify(input)}: ${shown.symbolic} | ${shown.numeric}`,
        )
      } catch (e) {
        assert.ok(e instanceof Error, `non-Error thrown for ${JSON.stringify(input)}: ${String(e)}`)
      }
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  '3 mod i shows an error, not the internal Error object',
  {
    todo: 'mod with a complex operand shows the Error(ErrorCode("incompatible-type"...)) text as its result',
  },
  () => {
    assert.equal(leaked(calculate('3 mod i', VARS).symbolic), undefined)
  },
)

test(
  'the empty call sqrt() shows an error, not the internal Error(missing) text',
  { todo: 'a call with no argument keeps its Error object in the symbolic result' },
  () => {
    assert.equal(leaked(calculate('sqrt()', VARS).symbolic), undefined)
  },
)

test(
  'the constant e called as a function shows an error, not the internal Error object',
  { todo: 'e() shows an Error(ErrorCode("expected-function"...)) text as its result' },
  () => {
    assert.equal(leaked(calculate('e()', VARS).symbolic), undefined)
  },
)

test(
  'km|to shows no NaN',
  {
    todo: 'a bar between names gives NaN as the result rather than an error or an unevaluated form',
  },
  () => {
    assert.notEqual(calculate('km|to', VARS).numeric, 'NaN')
  },
)

// 1.001 km reads back as 1000.9999999999999 m in floating point, so the value is checked within a tolerance
test('a bare metre added to kilometres is 1001 metres', () => {
  const value: unknown = evaluate(calculate('@m + 1 km', VARS).numeric, {})
  const metres = (value as { toNumber: (unit: string) => number }).toNumber('m')
  assert.ok(Math.abs(metres - 1001) <= 1e-9, `${metres}`)
})
