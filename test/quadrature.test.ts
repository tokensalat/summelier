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

test('reversed bounds give the negated integral', () => {
  const gaussian = (x: number) => Math.exp(-x * x)
  assert.ok(Math.abs((integral(gaussian, Infinity, 0) ?? NaN) + Math.sqrt(Math.PI) / 2) < 1e-9)
  assert.ok(Math.abs((integral((x) => x * x, 1, 0) ?? NaN) + 1 / 3) < 1e-12)
})

test('an integrand undefined at an interior point, such as 1/x through zero, has no value', () => {
  assert.equal(
    integral((x) => 1 / x, -1, 1),
    undefined,
  )
})

test('an integrand undefined everywhere on the range has no value, not zero', () => {
  assert.equal(
    integral(() => undefined, 0, 1),
    undefined,
  )
})

test('an integrable singularity at an endpoint still has its value', () => {
  assert.ok(Math.abs((integral((x) => 1 / Math.sqrt(x), 0, 1) ?? NaN) - 2) < 1e-6)
})
