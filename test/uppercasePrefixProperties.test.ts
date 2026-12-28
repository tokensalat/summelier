import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate, typesetInput } from '../src/engine.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261227)
const RUNS = propertyRuns(300)

// 0X and 0O take any tail; 0B is a prefix only before a digit
const hexOrOctal = fc
  .tuple(fc.constantFrom('0X', '0O'), fc.stringMatching(/^[0-9a-fA-Fgz.]{0,3}(i[0-9]{0,2})?$/))
  .map(([prefix, tail]) => `${prefix}${tail}`)
const binary = fc
  .stringMatching(/^[0-9][0-9a-fA-F.]{0,2}(i[0-9]{0,2})?$/)
  .map((tail) => `0B${tail}`)
const word = fc.oneof(hexOrOctal, binary)

// the word alone or inside an expression, as typed and with its prefix in lowercase
const pair = fc
  .tuple(
    fc.constantFrom('', '1+', '2*', '3-', '(', '[1, ', 'a = ', 'x = ', 'f(x) = x+'),
    word,
    fc.constantFrom('', '+1', '*2'),
  )
  .map(([before, typed, after]) => {
    const close = before === '(' ? ')' : before === '[1, ' ? ']' : ''
    const around = (middle: string) => `${before}${middle}${after}${close}`
    const lower = `${typed.slice(0, 2).toLowerCase()}${typed.slice(2)}`
    return { upper: around(typed), lower: around(lower) }
  })

type Outcome = { value: unknown } | { failed: { hint: boolean; pos: unknown } }

const outcome = async (run: () => unknown): Promise<Outcome> => {
  try {
    return { value: await run() }
  } catch (error) {
    const { hint, pos } = error as { hint?: unknown; pos?: unknown }
    return { failed: { hint: hint !== undefined, pos } }
  }
}

test('an uppercase base prefix calculates and typesets as the lowercase one', async () => {
  await fc.assert(
    fc.asyncProperty(pair, async ({ upper, lower }) => {
      assert.deepEqual(
        await outcome(async () => await calculate(upper, {})),
        await outcome(async () => await calculate(lower, {})),
        upper,
      )
      assert.deepEqual(
        await outcome(() => typesetInput(upper, {})),
        await outcome(() => typesetInput(lower, {})),
        upper,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
