import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertyRuns, propertySeed } from './propertyOptions.ts'
import { expand, type Vars } from '../src/engine.ts'
import { isSymbolNode, parseExactly } from '../src/math.ts'
import { sympyTreeOf } from '../src/sympy/tree.ts'
import { close, compute } from './sympy/compute.ts'

const SEED = propertySeed(20261228)
const RUNS = propertyRuns(60, process.env, 20)

interface Expression {
  readonly text: string
  /** The double value; NaN when doubles cannot be trusted as an oracle for it. */
  readonly value: number
}

const trusted = (value: number) => (Math.abs(value) < 1e8 ? value : NaN)
// a sum that cancels most of its digits is no oracle
const sum = (value: number, scale: number) =>
  Math.abs(value) > 1e-3 * Math.max(1, scale) ? trusted(value) : NaN

const leaf: fc.Arbitrary<Expression> = fc
  .integer({ min: 0, max: 9 })
  .map((n) => ({ text: `${n}`, value: n }))

const grown = (inner: fc.Arbitrary<Expression>): fc.Arbitrary<Expression> =>
  fc.oneof(
    fc.tuple(inner, fc.constantFrom('+', '-', '*', '/'), inner).map(([a, op, b]) => {
      const text = `(${a.text}${op}${b.text})`
      const scale = Math.abs(a.value) + Math.abs(b.value)
      if (op === '+') return { text, value: sum(a.value + b.value, scale) }
      if (op === '-') return { text, value: sum(a.value - b.value, scale) }
      if (op === '*') return { text, value: trusted(a.value * b.value) }
      return { text, value: trusted(a.value / b.value) }
    }),
    fc
      .tuple(inner, fc.integer({ min: 2, max: 3 }))
      .map(([a, n]) => ({ text: `(${a.text})^${n}`, value: trusted(a.value ** n) })),
    fc.tuple(inner, fc.constantFrom('sqrt', 'sin', 'cos')).map(([a, fn]) => {
      const value = Math[fn](a.value)
      // near a zero of sin or cos the double has few right digits
      return { text: `${fn}(${a.text})`, value: fn === 'sqrt' ? value : sum(value, 1) }
    }),
  )

test('numeric agrees with doubles and symbolic reads back to numeric', async () => {
  await fc.assert(
    fc.asyncProperty(grown(grown(leaf)), async ({ text, value }) => {
      fc.pre(Number.isFinite(value))
      const result = await compute(text)
      assert.equal(result.declined, false)
      close(result.numeric, value, 1e-9)
      if (result.symbolic === '') return
      close((await compute(result.symbolic!)).numeric, Number(result.numeric), 1e-12)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('long integer literals keep every digit, typed or stored', async () => {
  const long = fc.bigInt({ min: 10n ** 16n, max: 10n ** 40n })
  await fc.assert(
    fc.asyncProperty(long, long, async (a, b) => {
      assert.equal((await compute(`${a}+${b}`)).symbolic, `${a + b}`)
      assert.equal((await compute('v-w', { v: `${a}`, w: `${b}` })).symbolic, `${a - b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

const operand = fc.constantFrom('a', 'b', 'c', 'x', '2')
const formula = fc
  .tuple(operand, fc.constantFrom('+', '*', '-'), operand)
  .map((parts) => parts.join(''))

function namesIn(tree: unknown, names = new Set<string>()): Set<string> {
  if (typeof tree !== 'object' || tree === null) return names
  if ('sym' in tree) names.add(String(tree.sym))
  for (const value of Object.values(tree)) namesIn(value, names)
  return names
}

test('which stored names stay free follows the engine expansion', () => {
  const vars = fc.record({ a: formula, b: formula, c: formula }, { requiredKeys: [] })
  fc.assert(
    fc.property(formula, vars, (input, stored: Vars) => {
      const expanded = expand(parseExactly(input), stored, parseExactly)
      const want = new Set(expanded.filter((node) => isSymbolNode(node)).map(String))
      assert.deepEqual(namesIn(sympyTreeOf(input, stored)), want)
    }),
    { seed: SEED, numRuns: propertyRuns(300, process.env, 100) },
  )
})
