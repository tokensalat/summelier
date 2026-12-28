import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate, withAns, type Vars } from '../src/engine.ts'
import { exactResultPiece } from '../src/recall.ts'
import { preview } from '../src/preview.ts'
import { evaluate } from '../src/math.ts'
import type { Angle } from '../src/degrees.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261231)
const RUNS = propertyRuns(150)
const RELATIVE_TOLERANCE = 1e-12
const VARS: Vars = { a: '3', b: '1/2' }

// the calculator's own expressions: no equations, commands or names it does not know
const operand = fc.constantFrom(
  'x',
  '2',
  '3',
  '1/4',
  '2.5',
  'pi',
  'sqrt(4)',
  'abs(-2)',
  'a',
  'b',
  '(x+1)',
)
const binary = fc.constantFrom('+', '-', '*', '/', '^')
const expression = fc
  .tuple(operand, fc.array(fc.tuple(binary, operand), { maxLength: 2 }))
  .map(([first, rest]) => [first, ...rest.flat()].join(''))
const angle = fc.constantFrom<Angle>('rad', 'deg')

const valueOf = (text: string): number | undefined => {
  try {
    const value: unknown = evaluate(text, {})
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
  } catch {
    return undefined
  }
}

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))

test('a preview shows the same typeset input, exact result and value as calculate', async () => {
  await fc.assert(
    fc.asyncProperty(expression, angle, async (input, mode) => {
      const shown = await preview(input, VARS, mode)
      fc.pre(shown !== null)
      // a bare number or name previews with no result, by design, so only a shown result is compared
      fc.pre(shown.symbolic !== '')
      const { numeric, symbolic } = await calculate(input, VARS, false, mode)
      assert.equal(shown.symbolic, symbolic, input)
      assert.equal(shown.numeric, numeric, input)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the exact result recalled from a calculation calculates to the same value', async () => {
  await fc.assert(
    fc.asyncProperty(expression, angle, async (input, mode) => {
      const result = await calculate(input, VARS, false, mode)
      const value = valueOf(result.numeric)
      fc.pre(value !== undefined)
      const piece = exactResultPiece({ input, ...result })
      const recalled = await calculate(piece, withAns(VARS, result.ans), false, mode)
      const back = valueOf(recalled.numeric)
      assert.ok(
        back !== undefined && agrees(back, value),
        `${input} -> ${piece} -> ${recalled.numeric}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
