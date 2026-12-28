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

test('a length converted to metres is its count times its size in metres', async () => {
  await fc.assert(
    fc.asyncProperty(amount, length, async (n, [name, size]) => {
      const { numeric } = await calculate(`${n} ${name} to @m`, {})
      assert.ok(agrees(metresOf(numeric), n * size), `${n} ${name} -> ${numeric}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a length converted to metres and back keeps its count and unit', async () => {
  await fc.assert(
    fc.asyncProperty(amount, length, async (n, [name]) => {
      const { numeric } = await calculate(`(${n} ${name} to @m) to ${name}`, {})
      const expected = (await calculate(`${n} ${name}`, {})).numeric
      assert.ok(agrees(metresOf(numeric), metresOf(expected)), `${n} ${name} -> ${numeric}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a sum of two lengths has the same value in either order', async () => {
  await fc.assert(
    fc.asyncProperty(amount, length, amount, length, async (a, [first], b, [second]) => {
      const left = (await calculate(`${a} ${first} + ${b} ${second}`, {})).numeric
      const right = (await calculate(`${b} ${second} + ${a} ${first}`, {})).numeric
      assert.ok(agrees(metresOf(left), metresOf(right)), `${left} vs ${right}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a sum of three lengths has the same value however it is bracketed', async () => {
  await fc.assert(
    fc.asyncProperty(
      amount,
      length,
      amount,
      length,
      amount,
      length,
      async (a, [u], b, [v], c, [w]) => {
        const grouped = (await calculate(`(${a} ${u} + ${b} ${v}) + ${c} ${w}`, {})).numeric
        const other = (await calculate(`${a} ${u} + (${b} ${v} + ${c} ${w})`, {})).numeric
        assert.ok(agrees(metresOf(grouped), metresOf(other)), `${grouped} vs ${other}`)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a length in metres has the same value symbolic and numeric', async () => {
  await fc.assert(
    fc.asyncProperty(amount, length, async (n, [name]) => {
      const { symbolic, numeric } = await calculate(`${n} ${name} to @m`, {})
      assert.ok(agrees(metresOf(symbolic), metresOf(numeric)), `${symbolic} vs ${numeric}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a bare unit has no count of its own, so in a sum it counts as one of it, for @m and the longer names alike
const BARE_LENGTHS: ReadonlyArray<readonly [string, number]> = [['@m', 1], ...LENGTHS]
const bareLength = fc.constantFrom(...BARE_LENGTHS)

test('a bare unit in a sum or difference counts as one of it, on either side', async () => {
  await fc.assert(
    fc.asyncProperty(
      amount,
      length,
      bareLength,
      fc.constantFrom('+', '-'),
      fc.boolean(),
      fc.boolean(),
      fc.boolean(),
      async (n, [name, size], [bare, bareSize], operator, bareFirst, bracketed, negated) => {
        const counted = n * size
        const bareValue = negated ? -bareSize : bareSize
        const expected =
          operator === '+'
            ? bareValue + counted
            : bareFirst
              ? bareValue - counted
              : counted - bareValue
        const sign = negated ? '-' : ''
        const written = `${sign}${bracketed ? `(${bare})` : bare}`
        const text = bareFirst
          ? `${written} ${operator} ${n} ${name}`
          : `${n} ${name} ${operator} ${written}`
        const { numeric } = await calculate(text, {})
        assert.ok(agrees(metresOf(numeric), expected), `${text} -> ${numeric}`)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

// a bare unit with a sign or brackets around it, and the sign of its value once they are read
const WRITTEN_BARE: ReadonlyArray<readonly [(bare: string) => string, number]> = [
  [(bare) => bare, 1],
  [(bare) => `-${bare}`, -1],
  [(bare) => `+${bare}`, 1],
  [(bare) => `--${bare}`, 1],
  [(bare) => `(${bare})`, 1],
  [(bare) => `(-${bare})`, -1],
]
const writtenBare = fc.constantFrom(...WRITTEN_BARE)

test('a bare unit with signs or brackets around it in a sum counts as one of it', async () => {
  await fc.assert(
    fc.asyncProperty(
      amount,
      length,
      bareLength,
      writtenBare,
      fc.boolean(),
      async (n, [name, size], [bare, bareSize], [wrap, sign], bareFirst) => {
        const written = wrap(bare)
        const expected = sign * bareSize + n * size
        const text = bareFirst ? `${written} + ${n} ${name}` : `${n} ${name} + ${written}`
        const { numeric } = await calculate(text, {})
        assert.ok(agrees(metresOf(numeric), expected), `${text} -> ${numeric}`)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

// compound bare units, such as m^2 or km/hour, count as one of themselves in a sum
const COMPOUND_BARE: ReadonlyArray<readonly [string, string]> = [
  ['@m^2', 'm^2'],
  ['km/hour', 'km/hour'],
  ['@m*@s', 'm*s'],
]
const compoundBare = fc.constantFrom(...COMPOUND_BARE)

test('a bare compound unit in a sum counts as one of it', async () => {
  await fc.assert(
    fc.asyncProperty(amount, compoundBare, fc.boolean(), async (n, [bare, readable], bareFirst) => {
      const text = bareFirst ? `${bare} + ${n} ${bare}` : `${n} ${bare} + ${bare}`
      const { numeric } = await calculate(text, {})
      const value = (evaluate(numeric, {}) as MathUnit).toNumber(readable)
      assert.ok(agrees(value, n + 1), `${text} -> ${numeric}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a sum with a bare unit on one side equals the same sum written in another order', async () => {
  await fc.assert(
    fc.asyncProperty(amount, length, bareLength, async (n, [name], [bare]) => {
      const left = (await calculate(`${bare} + ${n} ${name} = ${n} ${name} + ${bare}`, {})).symbolic
      assert.equal(left, 'true', `${bare} + ${n} ${name}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a bare unit alone on one side of an equation counts as one of it', async () => {
  assert.equal((await calculate('@m = 1 @m', {})).symbolic, 'true')
  assert.equal((await calculate('1 hour = hour', {})).symbolic, 'true')
})

test('a bare unit alone on one side of an equation equals its count of one', async () => {
  await fc.assert(
    fc.asyncProperty(bareLength, async ([bare]) => {
      const { symbolic } = await calculate(`1 ${bare} = ${bare}`, {})
      assert.equal(symbolic, 'true', `1 ${bare} = ${bare}`)
      if (!bare.startsWith('@')) return
      assert.equal(
        (await calculate(`${bare} = 1 ${bare}`, {})).symbolic,
        'true',
        `${bare} = 1 ${bare}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
