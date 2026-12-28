import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate, typesetInput } from '../src/engine.ts'
import { preview } from '../src/preview.ts'
import { settled } from './unicodeOperatorOutcome.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261228)

const atom = fc.constantFrom(
  '2',
  '3.5',
  '10',
  '0',
  'x',
  'a',
  '2x',
  'pi',
  '20%',
  'sin(x)',
  'sin(30)',
)
const operator = fc.constantFrom('*', '/', '+', '-', ' of ', ' off ', '*-')

const { expression } = fc.letrec<{ expression: string }>((tie) => ({
  expression: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    atom,
    fc.tuple(tie('expression'), operator, tie('expression')).map((parts) => parts.join('')),
    tie('expression').map((inner) => `(${inner})`),
  ),
}))

// half-typed and broken inputs too
const soup = fc
  .array(fc.oneof(atom, operator, fc.constantFrom('(', ')', '[', ']', ',', '=', ' ', '^')), {
    maxLength: 7,
  })
  .map((parts) => parts.join(''))

const spellings = fc
  .oneof(expression, soup)
  .map((ascii) => ({ ascii, typed: ascii.replaceAll('*', '×').replaceAll('/', '÷') }))

test('× and ÷ give the outcome of * and /', async () => {
  await fc.assert(
    fc.asyncProperty(spellings, fc.constantFrom('rad', 'deg'), async ({ ascii, typed }, angle) => {
      for (const read of [
        async (input: string) => await calculate(input, {}, false, angle),
        (input: string) => typesetInput(input, {}, angle),
        async (input: string) => await preview(input, {}, angle),
      ])
        assert.deepEqual(await settled(() => read(typed)), await settled(() => read(ascii)))
    }),
    { seed: SEED, numRuns: propertyRuns(150, process.env, 20) },
  )
})
