import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { calculate, isConstant } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'
import { hasEngineValue } from '../src/mathjson.ts'
import { parsesTex } from '../src/tex.ts'

// one fixed seed for every property, so CI generates the same inputs on every run
const SEED = 20261224

// words the input reads as a keyword, a constant, a function or a unit are not unknown names
const KEYWORDS = new Set(['ans', 'in', 'to', 'mod', 'and', 'or', 'xor', 'not'])
const unknownWord = fc
  .stringMatching(/^[a-z]{2,6}$/)
  .filter((word) => !KEYWORDS.has(word) && !isConstant(word) && !hasEngineValue(word))

// the tex without its commands, so \mathit and \cdot never count as a name written out
const namesOnly = (tex: string) => tex.replace(/\s+/g, '').replace(/\\[A-Za-z]+/g, '')

test('a result with unknown names reads back as the same result text', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 999 }), unknownWord, unknownWord, (k, a, b) => {
      const { symbolic } = calculate(`${k} ${a} * ${b}`, {})
      assert.equal(calculate(symbolic, {}).symbolic, symbolic)
    }),
    { seed: SEED },
  )
})

test('unknown names in a product typeset as KaTeX and are never glued together', () => {
  fc.assert(
    fc.property(unknownWord, unknownWord, (a, b) => {
      const { symbolicTex } = calculate(`${a} * ${b}`, {})
      assert.ok(parsesTex(symbolicTex), symbolicTex)
      assert.ok(!namesOnly(symbolicTex).includes(a + b), symbolicTex)
      assert.ok(!namesOnly(symbolicTex).includes(b + a), symbolicTex)
      assert.ok(!symbolicTex.includes('\\mathrm'), symbolicTex)
    }),
    { seed: SEED },
  )
})

// names with a known value at every sample, all positive so that roots and fractional powers are real
const SAMPLES = { x: 2, foo: 3, x_1: 5, Bit: 7 }
const NAMES = ['x', 'foo', 'x_1', 'Bit']
const POWERS = ['2', '3', '1/2', '3/2', '1/3']

const expression = fc.letrec<{ expr: string }>((tie) => ({
  expr: fc.oneof(
    { maxDepth: 3 },
    fc.constantFrom(...NAMES),
    fc.integer({ min: 1, max: 9 }).map(String),
    fc.tuple(tie('expr'), tie('expr')).map(([a, b]) => `(${a}) * (${b})`),
    fc.tuple(tie('expr'), tie('expr')).map(([a, b]) => `(${a}) / (${b})`),
    tie('expr').map((a) => `sqrt(${a})`),
    fc.tuple(tie('expr'), fc.constantFrom(...POWERS)).map(([a, p]) => `(${a})^(${p})`),
  ),
})).expr

test('a result has the same value as its input at every sample of the names', () => {
  fc.assert(
    fc.property(expression, (input) => {
      const expected = evaluate(input, SAMPLES) as unknown
      const { symbolic, symbolicTex } = calculate(input, {})
      assert.ok(parsesTex(symbolicTex), `${input}: ${symbolicTex}`)
      const actual = evaluate(symbolic, SAMPLES) as unknown
      assert.equal(typeof actual, 'number', `${input} -> ${symbolic}`)
      assert.ok(
        Math.abs((actual as number) - (expected as number)) <= 1e-9 * Math.abs(expected as number),
        `${input} -> ${symbolic}: ${actual} != ${expected}`,
      )
    }),
    { seed: SEED },
  )
})

// ordinary words, each made of letters that happen to spell a unit or a unit's prefix
const ORDINARY = fc.constantFrom('drag', 'lift', 'speed', 'mint', 'dragon', 'lifted', 'bitter')

test('an ordinary name gets no unit hint, alone or beside a number', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 9 }), ORDINARY, (k, name) => {
      assert.equal(calculate(name, {}).hint, undefined, name)
      assert.equal(calculate(`${k} ${name}`, {}).hint, undefined, `${k} ${name}`)
    }),
    { seed: SEED },
  )
})
