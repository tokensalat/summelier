import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same equations
const SEED = propertySeed(20261228)
const RUNS = propertyRuns(120)

// cells whose roots are exact: integers, negatives, fractions, surds, pi, complex values and powers of sums
const cell = fc.constantFrom(
  '0',
  '1',
  '2',
  '-7',
  '1/4',
  '-1/9',
  'sqrt(2)',
  'sqrt(3)',
  '-sqrt(5)',
  'pi',
  '(pi + 1)^2',
  '2i',
  '1 + i',
)

// rows and columns of 1 to 3 each, so square, row, column and rectangular matrices all come up
const shape = fc.record({
  rows: fc.integer({ min: 1, max: 3 }),
  columns: fc.integer({ min: 1, max: 3 }),
})

const matrixOf = fc.tuple(shape).chain(([{ rows, columns }]) =>
  fc.array(fc.array(cell, { minLength: columns, maxLength: columns }), {
    minLength: rows,
    maxLength: rows,
  }),
)

const angle = fc.constantFrom('rad', 'deg') as fc.Arbitrary<'rad' | 'deg'>

const typed = (rows: readonly (readonly string[])[]) =>
  `[${rows.map((row) => row.join(', ')).join('; ')}]`

// the solution set of x^2 = M, element-wise, must read back as the same symbolic text
const assertReadsBack = async (
  input: string,
  vars: Record<string, string>,
  mode: 'rad' | 'deg',
) => {
  const { symbolic } = await calculate(input, vars, false, mode)
  fc.pre(symbolic.startsWith('x in {'))
  assert.equal((await calculate(symbolic, {}, false, mode)).symbolic, symbolic, input)
}

test('the solution set of x^2 = a matrix reads back with the same text, in any shape', async () => {
  await fc.assert(
    fc.asyncProperty(matrixOf, angle, async (rows, mode) => {
      await assertReadsBack(`x^2 = ${typed(rows)}`, {}, mode)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the solution set of x^2 = a matrix held by a variable reads back with the same text', async () => {
  await fc.assert(
    fc.asyncProperty(matrixOf, angle, async (rows, mode) => {
      await assertReadsBack('x^2 = A', { A: typed(rows) }, mode)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the solution set of x^2 = a vector reads back with the same text', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(cell, { minLength: 1, maxLength: 3 }), angle, async (cells, mode) => {
      await assertReadsBack(`x^2 = [${cells.join(', ')}]`, {}, mode)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
