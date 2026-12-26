import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same equations
const SEED = propertySeed(20261228)
const RUNS = propertyRuns(120)

// cells whose roots are exact: integers, surds, pi, a complex value and a power of a sum
const cell = fc.constantFrom(
  '0',
  '1',
  '2',
  '7',
  'sqrt(2)',
  'sqrt(3)',
  'pi',
  '(pi + 1)^2',
  '2i',
  '1 + i',
)

const matrixOf = (size: number) =>
  fc.array(fc.array(cell, { minLength: size, maxLength: size }), {
    minLength: size,
    maxLength: size,
  })

const typed = (rows: readonly (readonly string[])[]) =>
  `[${rows.map((row) => row.join(', ')).join('; ')}]`

// element-wise: x^2 = M squares each cell, so its solution set is the matrices of each cell's roots
for (const size of [1, 2]) {
  test(`the solution set of x^2 = a ${size}x${size} matrix reads back with the same text`, () => {
    fc.assert(
      fc.property(matrixOf(size), (rows) => {
        const { symbolic } = calculate(`x^2 = ${typed(rows)}`, {})
        fc.pre(symbolic.startsWith('x in {'))
        assert.equal(calculate(symbolic, {}).symbolic, symbolic, typed(rows))
      }),
      { seed: SEED, numRuns: RUNS },
    )
  })
}

test('a vector solution set reads back with the same text', () => {
  fc.assert(
    fc.property(fc.array(cell, { minLength: 1, maxLength: 3 }), (cells) => {
      const input = `x^2 = [${cells.join(', ')}]`
      const { symbolic } = calculate(input, {})
      fc.pre(symbolic.startsWith('x in {'))
      assert.equal(calculate(symbolic, {}).symbolic, symbolic, input)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
