import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parse } from '../src/math.ts'
import { lowerExactCalls } from '../src/exactCalls.ts'
import { toMathJson } from '../src/mathjson.ts'

const lowered = (source: string) => toMathJson(lowerExactCalls(parse(source)))

test('fraction of two numbers lowers to their division', () => {
  assert.deepEqual(lowered('fraction(1,3)'), ['Divide', 1, 3])
  assert.deepEqual(lowered('fraction(-7,3)'), ['Divide', ['Negate', 7], 3])
})

test('fraction or bignumber of one number lowers to that number', () => {
  assert.equal(lowered('fraction(2)'), 2)
  assert.equal(lowered('bignumber(2)'), 2)
})

test('a numeric string inside fraction lowers to its exact fraction', () => {
  assert.deepEqual(lowered('fraction("1/3")'), ['Divide', 1, 3])
  assert.equal(lowered('fraction("0.5")'), 0.5)
})

test('calls nested in an expression are lowered too', () => {
  assert.deepEqual(lowered('x*fraction(1,3)'), ['Multiply', 'x', ['Divide', 1, 3]])
})

test('other functions are left as they are', () => {
  assert.deepEqual(lowered('sin(x)'), ['Sin', 'x'])
})
