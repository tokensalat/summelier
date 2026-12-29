import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// each limit is slow, so the runs are few and the nightly multiplier is capped
const SEED = propertySeed(20261226)
const RUNS = propertyRuns(6, process.env, 3)
const scale = fc.integer({ min: 1, max: 5 })

test('c*x*(pi/2-atan(a*x)) has the limit c/a at Infinity', () => {
  fc.assert(
    fc.property(scale, scale, (a, c) => {
      const input = `limit(${c}*x*(pi/2-atan(${a}*x)),x,Infinity)`
      const shown = Number(calculate(input, {}).numeric)
      assert.ok(Math.abs(shown - c / a) < 1e-9, `${input} gave ${shown}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('atan(a*x)^x has the limit Infinity at Infinity', () => {
  fc.assert(
    fc.property(scale, (a) => {
      assert.equal(calculate(`limit(atan(${a}*x)^x,x,Infinity)`, {}).symbolic, 'Infinity')
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
