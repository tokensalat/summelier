import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same matrices
const SEED = propertySeed(20261225)
const RUNS = propertyRuns(60)
const TOLERANCE = 1e-9

const squareOf = (size: number) =>
  fc.array(fc.array(fc.integer({ min: -9, max: 9 }), { minLength: size, maxLength: size }), {
    minLength: size,
    maxLength: size,
  })

/** A matrix as typed: rows separated by `;`. */
const typed = (rows: readonly (readonly number[])[]) =>
  `[${rows.map((row) => row.join(',')).join(';')}]`

const numericOf = async (input: string): Promise<string> =>
  (await calculate(input, {}, false, 'rad')).numeric

/** The shown matrix as rows of numbers. */
const rowsOf = async (input: string): Promise<number[][]> => JSON.parse(await numericOf(input))

const determinantOf = async (rows: readonly (readonly number[])[]): Promise<number> =>
  Number(await numericOf(`det(${typed(rows)})`))

const identityOf = (size: number): number[][] =>
  Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, column) => (row === column ? 1 : 0)),
  )

const close = (rows: number[][], want: number[][]): boolean =>
  rows.every((row, i) => row.every((cell, j) => Math.abs(cell - want[i][j]) <= TOLERANCE))

for (const size of [2, 3]) {
  const pair = fc.tuple(squareOf(size), squareOf(size))

  test(`a ${size}x${size} matrix times its inverse is the identity`, async () => {
    await fc.assert(
      fc.asyncProperty(squareOf(size), async (rows) => {
        fc.pre((await determinantOf(rows)) !== 0)
        const product = await rowsOf(`${typed(rows)}*inv(${typed(rows)})`)
        assert.ok(close(product, identityOf(size)), JSON.stringify(rows))
      }),
      { seed: SEED, numRuns: RUNS },
    )
  })

  test(`the determinant of a ${size}x${size} product is the product of determinants`, async () => {
    await fc.assert(
      fc.asyncProperty(pair, async ([a, b]) => {
        const product = Number(await numericOf(`det(${typed(a)}*${typed(b)})`))
        const want = (await determinantOf(a)) * (await determinantOf(b))
        assert.ok(
          Math.abs(product - want) <= TOLERANCE * (1 + Math.abs(want)),
          `${product} ${want}`,
        )
      }),
      { seed: SEED, numRuns: RUNS },
    )
  })

  test(`the transpose of a ${size}x${size} product reverses its factors`, async () => {
    await fc.assert(
      fc.asyncProperty(pair, async ([a, b]) => {
        const left = await numericOf(`transpose(${typed(a)}*${typed(b)})`)
        const right = await numericOf(`transpose(${typed(b)})*transpose(${typed(a)})`)
        assert.equal(left, right)
      }),
      { seed: SEED, numRuns: RUNS },
    )
  })

  test(`transposing a ${size}x${size} matrix twice gives it back`, async () => {
    await fc.assert(
      fc.asyncProperty(squareOf(size), async (rows) => {
        assert.equal(
          await numericOf(`transpose(transpose(${typed(rows)}))`),
          await numericOf(typed(rows)),
        )
      }),
      { seed: SEED, numRuns: RUNS },
    )
  })

  test(`adding two ${size}x${size} matrices does not depend on their order`, async () => {
    await fc.assert(
      fc.asyncProperty(pair, async ([a, b]) => {
        assert.equal(
          await numericOf(`${typed(a)}+${typed(b)}`),
          await numericOf(`${typed(b)}+${typed(a)}`),
        )
      }),
      { seed: SEED, numRuns: RUNS },
    )
  })
}
