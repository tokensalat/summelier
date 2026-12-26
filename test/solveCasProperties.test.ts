import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'

// one fixed seed, so every run generates the same equations
const SEED = propertySeed(20261230)
const RUNS = propertyRuns(120)
const TOLERANCE = 1e-9

const valueOf = (text: string, scope: Record<string, number>): number | undefined => {
  try {
    const value: unknown = evaluate(text, scope)
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
  } catch {
    return undefined
  }
}

// the roots a solve shows as numbers: 'x = 3/2', or 'x in {3, 2}' for more than one
const shownRoots = (symbolic: string): number[] =>
  symbolic
    .replace(/^x\s*(=|in)\s*/, '')
    .replace(/[{}]/g, '')
    .split(',')
    .map((part) => Number(evaluate(part.trim(), {})))

const sameNumbers = (actual: readonly number[], expected: readonly number[]) => {
  const sorted = (xs: readonly number[]) => [...xs].sort((a, b) => a - b)
  const [got, want] = [sorted(actual), sorted(expected)]
  return got.length === want.length && got.every((x, i) => Math.abs(x - want[i]) <= TOLERANCE)
}

// a polynomial as a product of factors (x - r), each root r with a multiplicity of 1 or 2, times a lead
const rootedPolynomial = fc
  .record({
    lead: fc.constantFrom(1, 2, -3),
    roots: fc.array(fc.record({ root: fc.integer({ min: -4, max: 4 }), twice: fc.boolean() }), {
      minLength: 1,
      maxLength: 4,
    }),
  })
  .map(({ lead, roots }) => {
    const factors = roots.flatMap(({ root, twice }) =>
      Array.from({ length: twice ? 2 : 1 }, () => `(x-(${root}))`),
    )
    return {
      input: `solve(${lead}*${factors.join('*')} = 0, x)`,
      roots: [...new Set(roots.map(({ root }) => root))],
    }
  })

test('a polynomial with whole roots shows exactly its distinct roots, however they repeat', () => {
  fc.assert(
    fc.property(rootedPolynomial, ({ input, roots }) => {
      const { symbolic, roots: shown } = calculate(input, {}, false)
      assert.ok(sameNumbers(shown ?? shownRoots(symbolic), roots), `${input} -> ${symbolic}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// The bugs below are minimal inputs that fail today; each is a todo test until it is fixed.

test(
  'a triple root under a decimal leading coefficient, 0.5*(x-1)^3=0, shows x = 1',
  { todo: 'solve refuses a triple root when the leading coefficient is a decimal' },
  () => {
    const { roots } = calculate('solve(0.5*(x-1)^3 = 0, x)', {}, false)
    assert.ok(
      roots?.some((root) => Math.abs(root - 1) < TOLERANCE),
      `roots ${roots}`,
    )
  },
)

test(
  'the parametric roots of x^2+bx=0 include 0 at a negative b',
  {
    todo: 'the symbolic root formula uses sqrt(b^2), which is b, not -b, for a negative b, so 0 drops out',
  },
  () => {
    const { symbolic } = calculate('solve(x^2 + b*x = 0, x)', {})
    const roots = symbolic
      .replace(/^x\s*in\s*\{/, '')
      .replace(/\}$/, '')
      .split(', ')
    const values = roots.map((text) => valueOf(text, { b: -1.3 }))
    assert.ok(
      values.some((value) => value !== undefined && Math.abs(value) < TOLERANCE),
      `${symbolic} at b = -1.3 gives ${values}`,
    )
  },
)

test(
  'an exponential equation with one base, 2^x+2^(x+1)=12, shows x = 2',
  { todo: 'solve refuses a sum of powers of one base, though it reduces to 3*2^x = 12' },
  () => {
    const { roots } = calculate('solve(2^x + 2^(x+1) = 12, x)', {}, false)
    assert.ok(
      roots?.some((root) => Math.abs(root - 2) < TOLERANCE),
      `roots ${roots}`,
    )
  },
)

test(
  'the trigonometric equation 2*sin(x)*cos(x)=1 shows the root pi/4',
  { todo: 'solve refuses a product of sin and cos that reduces to sin(2x) = 1 by an identity' },
  () => {
    const { roots } = calculate('solve(2*sin(x)*cos(x) = 1, x)', {}, false)
    assert.ok(
      roots?.some((root) => Math.abs(root - Math.PI / 4) < TOLERANCE),
      `roots ${roots}`,
    )
  },
)
