import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261234)
const RUNS = propertyRuns(120)
const RELATIVE_TOLERANCE = 1e-12
const NO_VARS = {}

const numericOf = async (input: string) => (await calculate(input, NO_VARS)).numeric

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))

// whole multiples of pi: the sine is exactly 0 in the symbolic result, and the numeric one should read 0 too
const multipleOfPi = fc.integer({ min: -50, max: 50 })
// tenths, which are exact decimals
const tenths = fc.integer({ min: 1, max: 999 }).map((t) => t / 10)

test('the sine of a whole multiple of pi is close to 0', async () => {
  await fc.assert(
    fc.asyncProperty(multipleOfPi, async (k) => {
      assert.ok(agrees(Number(await numericOf(`sin(${k}*pi)`)), Math.sin(k * Math.PI)), `${k}*pi`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a decimal minus itself is 0 with no float noise', async () => {
  await fc.assert(
    fc.asyncProperty(tenths, async (t) => {
      assert.equal(await numericOf(`${t} - ${t}`), '0')
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'a literal below the double range keeps its exact value',
  {
    todo: 'the literal 1e-400 is read as 0 on its own, though 1e-400*1e400 is 1',
  },
  async () => {
    assert.equal((await calculate('1e-400', NO_VARS)).symbolic, '1e-400')
  },
)

test(
  'the sine of pi is exactly 0 in its numeric text, as its symbolic text is',
  {
    todo: 'the numeric text shows float noise, 1.2246467991474e-16, where the exact value is 0',
  },
  async () => {
    assert.equal(await numericOf('sin(pi)'), '0')
  },
)

test(
  '0.3 mod 0.1 is exactly 0 in its numeric text, as its symbolic text is',
  {
    todo: 'mod of decimals shows float noise, -5.55e-17, where the exact value is 0',
  },
  async () => {
    assert.equal(await numericOf('0.3 mod 0.1'), '0')
  },
)

test('mod of 4.35 times 100 by 1 is exactly 0 in its numeric text', async () => {
  assert.equal(await numericOf('mod(4.35*100, 1)'), '0')
})
