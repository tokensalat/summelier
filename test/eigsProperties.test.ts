import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { evaluate, formatValue } from '../src/math.ts'

// one fixed seed, so every run generates the same matrices
const SEED = 20261225
const REPEATS = 3

const integer = fc.integer({ min: -3, max: 3 })

// a square integer matrix, 2x2 or 3x3, that is not symmetric
const nonSymmetricMatrix = fc
  .constantFrom(2, 3)
  .chain((size) =>
    fc.array(integer, { minLength: size * size, maxLength: size * size }).map((cells) => {
      const rows = Array.from({ length: size }, (_, row) =>
        cells.slice(row * size, row * size + size),
      )
      return rows
    }),
  )
  .filter((rows) => rows.some((row, i) => row.some((cell, j) => cell !== rows[j][i])))

const asInput = (rows: readonly (readonly number[])[]): string =>
  `[${rows.map((row) => row.join(',')).join(';')}]`

// the text of each call, or undefined when eigs refuses the matrix, as it does one that does not converge
const printedCalls = (input: string): string[] | undefined => {
  try {
    return Array.from({ length: REPEATS }, () => formatValue(evaluate(input)))
  } catch {
    return undefined
  }
}

test('eigs of a generated non-symmetric matrix prints the same text on every call', () => {
  fc.assert(
    fc.property(nonSymmetricMatrix, (rows) => {
      const original = Math.random
      const input = `eigs(${asInput(rows)})`
      const printed = printedCalls(input)
      if (printed !== undefined) {
        assert.ok(
          printed.every((text) => text === printed[0]),
          `${input} printed ${printed.join(' then ')}`,
        )
      }
      assert.equal(Math.random, original, input)
    }),
    { seed: SEED, numRuns: 200 },
  )
})
