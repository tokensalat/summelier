import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import type { Angle } from '../src/degrees.ts'

const SEED = propertySeed(20261229)
const RUNS = propertyRuns(100)

// each of these makes Compute Engine put an Error(...) node in its result
const broken = fc.constantFrom(
  'x%i',
  '_%i',
  'i%x',
  'Sum',
  'Product',
  'sin(x,1)',
  'sqrt(x,i)',
  'log(x,1,2)',
)
// what can stand around it, a coefficient written straight against it among them
const around = fc.constantFrom<(e: string) => string>(
  (e) => e,
  (e) => `2*(${e})`,
  (e) => `0*(${e})`,
  (e) => `7(${e})`,
  (e) => `(${e})+1`,
  (e) => `1-(${e})`,
  (e) => `-(${e})`,
  (e) => `(${e})*x`,
  (e) => `(${e})/3`,
  (e) => `(${e})^2`,
  (e) => `2^(${e})`,
  (e) => `(2*(${e}))!`,
)
const input = fc
  .tuple(broken, fc.array(around, { maxLength: 3 }), fc.constantFrom('', 'y = ', 'g(x) = '))
  .map(([core, wraps, head]) => head + wraps.reduce<string>((e, wrap) => wrap(e), core))
const angle = fc.constantFrom<Angle>('rad', 'deg')

test('no expression around a failed step shows the Error node', () => {
  fc.assert(
    fc.property(input, angle, (typed, mode) => {
      let shown: string[]
      try {
        const { symbolic, numeric, symbolicTex } = calculate(typed, {}, false, mode)
        shown = [symbolic, numeric, symbolicTex]
      } catch (e) {
        assert.ok(e instanceof Error, `non-Error thrown for ${typed}: ${String(e)}`)
        shown = [e.message]
      }
      assert.doesNotMatch(shown.join(' | '), /Error\(|\\error\b/, `${mode} ${typed}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
