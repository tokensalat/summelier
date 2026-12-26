import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { evaluate, formatValue } from '../src/math.ts'

// one fixed seed, so every run generates the same matrices
const SEED = propertySeed(20261225)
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

// what one call gives: its printed text, or the message of the error it throws, so a refusal is an outcome too
const outcomeOfCall = (input: string): string => {
  try {
    return formatValue(evaluate(input))
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`
  }
}

const outcomesOf = (input: string): string[] =>
  Array.from({ length: REPEATS }, () => outcomeOfCall(input))

test('eigs of a generated non-symmetric matrix prints the same text on every call', () => {
  fc.assert(
    fc.property(nonSymmetricMatrix, (rows) => {
      const original = Math.random
      const input = `eigs(${asInput(rows)})`
      const outcomes = outcomesOf(input)
      assert.ok(
        outcomes.every((outcome) => outcome === outcomes[0]),
        `${input} gave ${outcomes.join(' then ')}`,
      )
      assert.equal(Math.random, original, input)
    }),
    { seed: SEED, numRuns: propertyRuns(200) },
  )
})
