import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate, typesetInput } from '../src/engine.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261226)
const RUNS = propertyRuns(300)

// a base prefix, then a tail of digits, letters and points, maybe with an i bit size
const basePrefix = fc.constantFrom('0b', '0x', '0o')
const tail = fc.stringMatching(/^[0-9a-z.]{0,3}(i[0-9]{0,2})?$/)
const baseWord = fc.tuple(basePrefix, tail).map(([prefix, rest]) => `${prefix}${rest}`)
const inExpression = fc.oneof(
  fc.tuple(baseWord, fc.constantFrom('1+', '2*', '3-')).map(([word, before]) => `${before}${word}`),
  fc.tuple(baseWord, fc.constantFrom('+1', '*2')).map(([word, after]) => `${word}${after}`),
)
const generated = fc.oneof(baseWord, inExpression)

// digits outside each base, and a bit size with no digits that fits, or a decimal point with a bit size
const digitOutsideBase = fc
  .oneof(
    fc.tuple(fc.constant('0b'), fc.constantFrom('2', '5', '9')),
    fc.tuple(fc.constant('0o'), fc.constantFrom('8', '9')),
    fc.tuple(fc.constant('0x'), fc.constantFrom('g', 'z')),
  )
  .map(([prefix, digit]) => `${prefix}${digit}`)
const sizeWithoutDigits = fc
  .tuple(basePrefix, fc.constantFrom('1', 'f'))
  .map(([prefix, digit]) => `${prefix}${digit}i`)
const knownInvalid = fc.oneof(
  basePrefix,
  digitOutsideBase,
  sizeWithoutDigits,
  fc.constantFrom('0b1.1i8', '0b10.1i4'),
)

// an app error names what to write (hint) or where the syntax failed (pos)
const isAppError = (error: unknown): boolean => {
  const { hint, pos } = error as { hint?: unknown; pos?: unknown }
  return hint !== undefined || pos !== undefined
}

test('a base prefix input only throws errors the app made, from calculate and from typesetting', async () => {
  await fc.assert(
    fc.asyncProperty(generated, async (input) => {
      for (const run of [async () => await calculate(input, {}), () => typesetInput(input, {})]) {
        try {
          await run()
        } catch (error) {
          assert.ok(isAppError(error), input)
        }
      }
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a base prefix input that is not a number throws an error with a hint', async () => {
  await fc.assert(
    fc.asyncProperty(knownInvalid, async (input) => {
      await assert.rejects(
        async () => await calculate(input, {}),
        (error: { hint?: unknown }) => error.hint !== undefined,
        input,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
