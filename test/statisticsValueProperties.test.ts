import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same lists
const SEED = propertySeed(20261233)
const RUNS = propertyRuns(120)
const RELATIVE_TOLERANCE = 1e-12
const NO_VARS = {}

const numericOf = async (input: string) => (await calculate(input, NO_VARS)).numeric

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))

const listOf = (values: readonly number[]) => `[${values.join(', ')}]`

const values = fc.array(fc.integer({ min: -100, max: 100 }), { minLength: 1, maxLength: 8 })

const sumOf = (xs: readonly number[]) => xs.reduce((total, x) => total + x, 0)
const meanOf = (xs: readonly number[]) => sumOf(xs) / xs.length
const medianOf = (xs: readonly number[]) => {
  const sorted = [...xs].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
const sampleVarianceOf = (xs: readonly number[]) => {
  const mean = meanOf(xs)
  return sumOf(xs.map((x) => (x - mean) ** 2)) / (xs.length - 1)
}

test('sum, mean, min and max of a list of whole numbers are their values', async () => {
  await fc.assert(
    fc.asyncProperty(values, async (xs) => {
      const list = listOf(xs)
      assert.equal(Number(await numericOf(`sum(${list})`)), sumOf(xs), list)
      assert.ok(agrees(Number(await numericOf(`mean(${list})`)), meanOf(xs)), list)
      assert.equal(Number(await numericOf(`min(${list})`)), Math.min(...xs), list)
      assert.equal(Number(await numericOf(`max(${list})`)), Math.max(...xs), list)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the median of a list of whole numbers is the middle value, or the mean of the two middle ones', async () => {
  await fc.assert(
    fc.asyncProperty(values, async (xs) => {
      assert.ok(agrees(Number(await numericOf(`median(${listOf(xs)})`)), medianOf(xs)), listOf(xs))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the sample variance and standard deviation of a list are the n minus 1 forms', async () => {
  await fc.assert(
    fc.asyncProperty(
      values.filter((xs) => xs.length >= 2),
      async (xs) => {
        const variance = sampleVarianceOf(xs)
        assert.ok(agrees(Number(await numericOf(`variance(${listOf(xs)})`)), variance), listOf(xs))
        assert.ok(
          agrees(Number(await numericOf(`std(${listOf(xs)})`)), Math.sqrt(variance)),
          listOf(xs),
        )
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the sum of a list does not depend on the order of its values', async () => {
  await fc.assert(
    fc.asyncProperty(values, async (xs) => {
      assert.equal(
        await numericOf(`sum(${listOf(xs)})`),
        await numericOf(`sum(${listOf([...xs].reverse())})`),
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'the product of an empty list is 1, the empty product',
  {
    todo: 'prod of an empty list throws, though sum of an empty list is 0',
  },
  async () => {
    assert.equal(await numericOf('prod([])'), '1')
  },
)

test(
  'the mean of two huge values is the value, not an overflow',
  {
    todo: 'mean of two values near the top of the double range shows Infinity',
  },
  async () => {
    assert.equal(Number(await numericOf('mean([1e308, 1e308])')), 1e308)
  },
)
