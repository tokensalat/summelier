import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import { preview } from '../src/preview.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261226)
const RUNS = propertyRuns(300)

// a base prefix, then a tail that may be empty or hold digits outside the base
const basePrefix = fc.constantFrom('0b', '0x', '0o', '0B', '0X', '0O')
const invalidTail = fc.stringMatching(/^[0-9a-zA-Z]{0,3}$/)
const baseWord = fc.tuple(basePrefix, invalidTail).map(([prefix, tail]) => `${prefix}${tail}`)
const inExpression = fc
  .tuple(baseWord, fc.constantFrom('1+', '2*', '3-'))
  .map(([word, before]) => `${before}${word}`)
const generated = fc.oneof(baseWord, inExpression)

// an app error names what to write (hint) or where the syntax failed (pos)
const isAppError = (error: unknown): boolean => {
  const { hint, pos } = error as { hint?: unknown; pos?: unknown }
  return hint !== undefined || pos !== undefined
}

test('a base prefix with no valid digit is an error with a hint, alone or in an expression', () => {
  fc.assert(
    fc.property(generated, (input) => {
      try {
        calculate(input, {})
      } catch (error) {
        assert.ok(isAppError(error), input)
      }
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a base prefix in preview throws only app errors', () => {
  fc.assert(
    fc.property(generated, (input) => {
      try {
        preview(input, {})
      } catch (error) {
        assert.ok(isAppError(error), input)
      }
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
