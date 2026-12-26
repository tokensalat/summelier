import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate, type Vars } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'

// one fixed seed, so every run generates the same expressions
const SEED = propertySeed(20261228)
const RUNS = propertyRuns(80)
const VARS: Vars = { a: '0.7' }
const SCOPE = { a: 0.7 }
const RELATIVE_TOLERANCE = 1e-4
const STEP = 1e-6
const POINTS = [0.37, -0.62, 1.21]

// a leaf or a sum, product, quotient, power or function of expressions; the denominator is never zero
const expression = fc.letrec((tie) => ({
  node: fc.oneof(
    { maxDepth: 3 },
    fc.constantFrom('x', 'x', '2', '3', '1/2', 'a', '0.5'),
    fc
      .tuple(tie('node'), tie('node'), fc.constantFrom('+', '-', '*'))
      .map(([left, right, op]) => `(${left}) ${op} (${right})`),
    fc.tuple(tie('node'), tie('node')).map(([top, bottom]) => `(${top}) / ((${bottom})^2 + 1)`),
    fc
      .tuple(tie('node'), fc.constantFrom('sin', 'cos', 'exp'))
      .map(([inner, fn]) => `${fn}(${inner})`),
    fc.tuple(tie('node'), fc.constantFrom(2, 3)).map(([inner, power]) => `(${inner})^${power}`),
  ),
})).node

// the shown result, or undefined when the command refuses the input as it cannot solve it
const resultOf = (input: string, vars: Vars = VARS) => {
  try {
    return calculate(input, vars)
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("Can't")) return undefined
    throw e
  }
}

const valueOf = (text: string, scope: Record<string, number>): number | undefined => {
  try {
    const value: unknown = evaluate(text, scope)
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
  } catch {
    return undefined
  }
}

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * (1 + Math.abs(expected))

test('diff agrees with a central difference of the expression at sample points', () => {
  fc.assert(
    fc.property(expression, (input) => {
      const result = resultOf(`diff(${input}, x)`)
      if (!result) return
      for (const x of POINTS) {
        const above = valueOf(input, { ...SCOPE, x: x + STEP })
        const below = valueOf(input, { ...SCOPE, x: x - STEP })
        const got = valueOf(result.symbolic, { ...SCOPE, x })
        if (above === undefined || below === undefined || got === undefined) continue
        const slope = (above - below) / (2 * STEP)
        assert.ok(agrees(got, slope), `diff(${input}) = ${result.symbolic} at ${x}`)
      }
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('an indefinite integral differentiates back to its integrand at sample points', () => {
  fc.assert(
    fc.property(expression, (input) => {
      const result = resultOf(`integrate(${input}, x)`)
      if (!result) return
      for (const x of POINTS) {
        const above = valueOf(result.symbolic, { ...SCOPE, x: x + STEP })
        const below = valueOf(result.symbolic, { ...SCOPE, x: x - STEP })
        const want = valueOf(input, { ...SCOPE, x })
        if (above === undefined || below === undefined || want === undefined) continue
        const slope = (above - below) / (2 * STEP)
        assert.ok(agrees(slope, want), `integrate(${input}) = ${result.symbolic} at ${x}`)
      }
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// Simpson's rule with enough intervals that the quadrature error is far below the tolerance
const SIMPSON_INTERVALS = 2000
const simpson = (f: (x: number) => number | undefined, lower: number, upper: number) => {
  const step = (upper - lower) / SIMPSON_INTERVALS
  let sum = 0
  for (let i = 0; i <= SIMPSON_INTERVALS; i++) {
    const value = f(lower + i * step)
    if (value === undefined) return undefined
    const weight = i === 0 || i === SIMPSON_INTERVALS ? 1 : i % 2 === 1 ? 4 : 2
    sum += weight * value
  }
  return (sum * step) / 3
}

test('a definite integral equals the Simpson quadrature of the expression between its bounds', () => {
  fc.assert(
    fc.property(expression, (input) => {
      const result = resultOf(`integrate(${input}, x, 0.2, 1.5)`)
      if (!result) return
      const want = simpson((x) => valueOf(input, { ...SCOPE, x }), 0.2, 1.5)
      const got = valueOf(result.symbolic, SCOPE)
      if (want === undefined || got === undefined) return
      assert.ok(agrees(got, want), `integrate(${input}, x, 0.2, 1.5) = ${result.symbolic}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a limit at a point equals the expression at points a tiny step either side', () => {
  fc.assert(
    fc.property(expression, fc.constantFrom(0, 1, -2), (input, point) => {
      const result = resultOf(`limit(${input}, x, ${point})`)
      if (!result) return
      const above = valueOf(input, { ...SCOPE, x: point + 1e-7 })
      const below = valueOf(input, { ...SCOPE, x: point - 1e-7 })
      if (above === undefined || below === undefined) return
      if (!agrees(above, below)) return
      const got = valueOf(result.symbolic, SCOPE)
      assert.ok(
        got !== undefined && agrees(got, above),
        `limit(${input}, x, ${point}) = ${result.symbolic}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// The bugs below are minimal inputs that fail today; each is a todo test until it is fixed.

const valueAtHalf = (symbolic: string) => valueOf(symbolic, { x: 0.5 })

test(
  'diff of sinh(x) is cosh(x), not a refusal',
  {
    todo: 'diff refuses sinh: the radian hyperbolic and reciprocal functions are not mapped to Compute Engine',
  },
  () => {
    const shown = calculate('diff(sinh(x), x)', {}).symbolic
    assert.ok(agrees(valueAtHalf(shown) ?? NaN, Math.cosh(0.5)), shown)
  },
)

test(
  'solve of sinh(x)=1 shows x = asinh(1), not a math.js error',
  { todo: 'sinh is left as a bare name, so solve reports the raw "sinh is not a function" error' },
  () => {
    const { roots } = calculate('solve(sinh(x) = 1, x)', {}, false)
    assert.ok(
      roots?.some((root) => agrees(root, Math.asinh(1))),
      `roots ${roots}`,
    )
  },
)

test(
  'the definite integral of abs(x) from -1 to 2 is 5/2, not a refusal',
  { todo: 'a definite integral across the kink of abs with a negative lower bound is refused' },
  () => {
    const shown = calculate('integrate(abs(x), x, -1, 2)', {}).numeric
    assert.ok(agrees(Number(shown), 2.5), shown)
  },
)
