import assert from 'node:assert/strict'
import { test } from 'node:test'
import { integral } from '../src/quadrature.ts'

test('a finite integral is found to the precision of the check', () => {
  assert.ok(Math.abs((integral((x) => x * x, 0, 1) ?? NaN) - 1 / 3) < 1e-12)
})

test('an integral over the whole line uses the transform for infinite bounds', () => {
  const gaussian = (x: number) => Math.exp(-x * x)
  assert.ok(Math.abs((integral(gaussian, -Infinity, Infinity) ?? NaN) - Math.sqrt(Math.PI)) < 1e-9)
})

test('an integral that does not settle, such as one through a pole, has no value', () => {
  assert.equal(
    integral((x) => 1 / (x * x), 0, 1),
    undefined,
  )
  assert.equal(
    integral((x) => Math.exp(1 / x) / (x * x), -1, 1),
    undefined,
  )
})
