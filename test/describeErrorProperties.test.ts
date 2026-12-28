import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate, type Vars } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20270102)
const RUNS = propertyRuns(200)
const VARS: Vars = { a: '3', b: '1/2' }
// a numeric text read back as its number; a text that is not a number is a failed test
const evaluateText = (text: string): number => {
  const value: unknown = evaluate(text, {})
  assert.equal(typeof value, 'number', text)
  return value as number
}

// a math.js function that refuses a count below one, so every negative count is a real error
const refusingCall = fc.constantFrom('ones', 'identity', 'factorial')
const negativeCount = fc.integer({ min: 1, max: 50 })

test('a call math.js refuses with a negative count is an error, never an echo of the call', async () => {
  await fc.assert(
    fc.asyncProperty(refusingCall, negativeCount, async (name, count) => {
      const input = `${name}(-${count})`
      await assert.rejects(async () => await calculate(input, VARS), Error, input)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a name that is neither defined nor a constant or unit has no value, so its call stays symbolic
const freeName = fc.constantFrom('x', 'y', 'z', 'q', 'w')
const freeTemplate = fc.constantFrom(
  (name: string) => `${name}+1`,
  (name: string) => `2*${name}`,
  (name: string) => `sqrt(${name})`,
  (name: string) => `foo(${name})`,
)

test('an expression with a free name stays symbolic and is not an error', async () => {
  await fc.assert(
    fc.asyncProperty(freeName, freeTemplate, async (name, template) => {
      const { symbolic, numeric } = await calculate(template(name), VARS)
      assert.ok(symbolic.includes(name), `${template(name)} lost ${name}: ${symbolic}`)
      assert.equal(numeric, '')
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// fraction(p, q) is the division p/q, whatever p is: its value is the value of the division
const dividend = fc.constantFrom('2', '7', '-5', 'pi', '0.5')
const divisor = fc.integer({ min: 1, max: 12 })

test('fraction(p, q) has the value of p/q', async () => {
  await fc.assert(
    fc.asyncProperty(dividend, divisor, async (p, q) => {
      const fractionValue = Number(
        evaluateText((await calculate(`fraction(${p},${q})`, VARS)).numeric),
      )
      const divisionValue = Number(evaluateText((await calculate(`(${p})/(${q})`, VARS)).numeric))
      assert.ok(Math.abs(fractionValue - divisionValue) < 1e-9, `fraction(${p},${q})`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
