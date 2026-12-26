import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { calculate, type Vars } from '../src/engine.ts'

// one fixed seed, so every run generates the same inputs
const SEED = 20270102
const RUNS = 200
const VARS: Vars = { a: '3', b: '1/2' }

// a math.js function that refuses a count below one, so every negative count is a real error
const refusingCall = fc.constantFrom('ones', 'identity', 'factorial')
const negativeCount = fc.integer({ min: 1, max: 50 })

test('a call math.js refuses with a negative count is an error, never an echo of the call', () => {
  fc.assert(
    fc.property(refusingCall, negativeCount, (name, count) => {
      const input = `${name}(-${count})`
      assert.throws(() => calculate(input, VARS), Error, input)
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

test('an expression with a free name stays symbolic and is not an error', () => {
  fc.assert(
    fc.property(freeName, freeTemplate, (name, template) => {
      const { symbolic, numeric } = calculate(template(name), VARS)
      assert.ok(symbolic.includes(name), `${template(name)} lost ${name}: ${symbolic}`)
      assert.equal(numeric, '')
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
