import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import type { Unit as MathUnit } from 'mathjs'
import { evaluate } from '../src/math.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261228)
const RUNS = propertyRuns(150)
const RELATIVE_TOLERANCE = 1e-12

// length units and their size in metres, as the calculator names them
const LENGTHS: ReadonlyArray<readonly [string, number]> = [
  ['km', 1000],
  ['cm', 0.01],
  ['mm', 0.001],
  ['ft', 0.3048],
  ['in', 0.0254],
  ['yd', 0.9144],
  ['mile', 1609.344],
]
const length = fc.constantFrom(...LENGTHS)
const amount = fc.integer({ min: 1, max: 999 })

// the value of a result in metres, read from its shown text
const metresOf = (text: string): number => {
  const value: unknown = evaluate(text, {})
  assert.ok(value !== null && typeof value === 'object' && 'toSI' in value, text)
  return (value as MathUnit).toNumber('m')
}

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(Math.abs(expected), 1e-300)

test('a length converted to metres is its count times its size in metres', () => {
  fc.assert(
    fc.property(amount, length, (n, [name, size]) => {
      const { numeric } = calculate(`${n} ${name} to @m`, {})
      assert.ok(agrees(metresOf(numeric), n * size), `${n} ${name} -> ${numeric}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a length converted to metres and back keeps its count and unit', () => {
  fc.assert(
    fc.property(amount, length, (n, [name]) => {
      const { numeric } = calculate(`(${n} ${name} to @m) to ${name}`, {})
      const expected = calculate(`${n} ${name}`, {}).numeric
      assert.ok(agrees(metresOf(numeric), metresOf(expected)), `${n} ${name} -> ${numeric}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a sum of two lengths has the same value in either order', () => {
  fc.assert(
    fc.property(amount, length, amount, length, (a, [first], b, [second]) => {
      const left = calculate(`${a} ${first} + ${b} ${second}`, {}).numeric
      const right = calculate(`${b} ${second} + ${a} ${first}`, {}).numeric
      assert.ok(agrees(metresOf(left), metresOf(right)), `${left} vs ${right}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a sum of three lengths has the same value however it is bracketed', () => {
  fc.assert(
    fc.property(amount, length, amount, length, amount, length, (a, [u], b, [v], c, [w]) => {
      const grouped = calculate(`(${a} ${u} + ${b} ${v}) + ${c} ${w}`, {}).numeric
      const other = calculate(`${a} ${u} + (${b} ${v} + ${c} ${w})`, {}).numeric
      assert.ok(agrees(metresOf(grouped), metresOf(other)), `${grouped} vs ${other}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a length in metres has the same value symbolic and numeric', () => {
  fc.assert(
    fc.property(amount, length, (n, [name]) => {
      const { symbolic, numeric } = calculate(`${n} ${name} to @m`, {})
      assert.ok(agrees(metresOf(symbolic), metresOf(numeric)), `${symbolic} vs ${numeric}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
