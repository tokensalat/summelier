import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withAns, type Vars } from '../../src/engine.ts'
import { sympyTreeOf } from '../../src/sympy/tree.ts'

const functions: Vars = { f: 'f(x) = x^2' }

test('what SymPy does not compute here gives no tree and does not throw', () => {
  const cases: [string, Vars?][] = [
    ['5 cm'],
    ['@m*2'],
    ['"abc"'],
    ['[1, 2]'],
    ['1 < 2'],
    ['1 == 1'],
    ['solve(x=1)'],
    ['solve(x=9^9^9)'],
    ['integrate(x, x)'],
    ['x = 3'],
    ['g(x) = x'],
    ['gamma(3)'],
    ['floor(2.5)'],
    ['sin(1, 2)'],
    ['f', functions],
    ['f + 1', functions],
    ['f(1, 2)', functions],
    ['ans*2'],
    ['ans*2', { ans: '' }],
    ['2+'],
    ['('],
    ['1'.repeat(5000)],
    ['1e100000'],
  ]
  for (const [input, vars = {}] of cases)
    assert.equal(sympyTreeOf(input, vars), undefined, input.slice(0, 40))
})

test('literals keep every typed digit', () => {
  const tree = sympyTreeOf('0.1000000000000000000001 + 1', withAns({}, undefined))
  assert.match(JSON.stringify(tree), /"0\.1000000000000000000001"/)
})
