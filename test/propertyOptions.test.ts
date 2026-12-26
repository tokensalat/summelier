import assert from 'node:assert/strict'
import { test } from 'node:test'
import { propertyRuns, propertySeed } from './propertyOptions.ts'

test('propertySeed keeps the fixed seed when PROPERTY_SEED is unset', () => {
  assert.equal(propertySeed(20261226, {}), 20261226)
})

test('propertySeed keeps the fixed seed when PROPERTY_SEED is empty', () => {
  assert.equal(propertySeed(20261226, { PROPERTY_SEED: '' }), 20261226)
})

test('propertySeed replaces the fixed seed with PROPERTY_SEED', () => {
  assert.equal(propertySeed(20261226, { PROPERTY_SEED: '42' }), 42)
})

test('propertySeed accepts negative 32-bit seeds', () => {
  assert.equal(propertySeed(1, { PROPERTY_SEED: '-1819918769' }), -1819918769)
})

test('propertySeed rejects a value that is not an integer', () => {
  assert.throws(() => propertySeed(1, { PROPERTY_SEED: '1.5' }), RangeError)
  assert.throws(() => propertySeed(1, { PROPERTY_SEED: 'abc' }), RangeError)
})

test('propertySeed rejects an integer outside the 32-bit range', () => {
  assert.throws(() => propertySeed(1, { PROPERTY_SEED: '2147483648' }), RangeError)
  assert.throws(() => propertySeed(1, { PROPERTY_SEED: '-2147483649' }), RangeError)
})

test('propertyRuns keeps the base run count when PROPERTY_RUNS_MULTIPLIER is unset', () => {
  assert.equal(propertyRuns(150, {}), 150)
})

test('propertyRuns keeps the base run count when PROPERTY_RUNS_MULTIPLIER is empty', () => {
  assert.equal(propertyRuns(150, { PROPERTY_RUNS_MULTIPLIER: '' }), 150)
})

test('propertyRuns multiplies the base run count by PROPERTY_RUNS_MULTIPLIER', () => {
  assert.equal(propertyRuns(150, { PROPERTY_RUNS_MULTIPLIER: '20' }), 3000)
})

test('propertyRuns rejects a multiplier below one', () => {
  assert.throws(() => propertyRuns(150, { PROPERTY_RUNS_MULTIPLIER: '0' }), RangeError)
  assert.throws(() => propertyRuns(150, { PROPERTY_RUNS_MULTIPLIER: '-2' }), RangeError)
})

test('propertyRuns rejects a multiplier that is not an integer', () => {
  assert.throws(() => propertyRuns(150, { PROPERTY_RUNS_MULTIPLIER: '2.5' }), RangeError)
  assert.throws(() => propertyRuns(150, { PROPERTY_RUNS_MULTIPLIER: 'many' }), RangeError)
})

test('propertyRuns caps the multiplier at the given maximum', () => {
  assert.equal(propertyRuns(300, { PROPERTY_RUNS_MULTIPLIER: '20' }, 2), 600)
})

test('propertyRuns keeps a multiplier below the given maximum', () => {
  assert.equal(propertyRuns(300, { PROPERTY_RUNS_MULTIPLIER: '1' }, 2), 300)
})
