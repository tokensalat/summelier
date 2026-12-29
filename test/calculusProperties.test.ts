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

const toleranceOf = (expected: number) => RELATIVE_TOLERANCE * (1 + Math.abs(expected))

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= toleranceOf(expected)

// rounding in the two function values can move the central difference by about eps*|f|/STEP;
// a point where that exceeds the tolerance cannot show a wrong derivative, so it is not compared
const roundingNoise = (above: number, below: number) =>
  (Number.EPSILON * Math.max(Math.abs(above), Math.abs(below))) / STEP

// the first sample point where the derivative disagrees with the central difference, if any
const derivativeMismatch = (input: string, derivative: string): string | undefined => {
  for (const x of POINTS) {
    const above = valueOf(input, { ...SCOPE, x: x + STEP })
    const below = valueOf(input, { ...SCOPE, x: x - STEP })
    const got = valueOf(derivative, { ...SCOPE, x })
    if (above === undefined || below === undefined || got === undefined) continue
    const slope = (above - below) / (2 * STEP)
    if (roundingNoise(above, below) > toleranceOf(slope)) continue
    if (!agrees(got, slope)) return `diff(${input}) = ${derivative} at ${x}`
  }
  return undefined
}

test('diff agrees with a central difference of the expression at sample points', () => {
  fc.assert(
    fc.property(expression, (input) => {
      const result = resultOf(`diff(${input}, x)`)
      if (!result) return
      const mismatch = derivativeMismatch(input, result.symbolic)
      assert.ok(!mismatch, mismatch)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// exp(27) is about 5e11, so the central difference of this expression is rounding noise and no
// point is compared; the derivative is instead checked against that of the quotient alone
test('diff of a quotient plus exp(27) matches the derivative of the quotient', () => {
  const quotient = '(x) / ((x)^2 + 1)'
  const input = `(${quotient}) + (exp((3)^3))`
  const result = resultOf(`diff(${input}, x)`)
  assert.ok(result, 'diff of the quotient plus exp(27) is refused')
  assert.equal(derivativeMismatch(input, result.symbolic), undefined)
  const reduced = calculate(`diff(${quotient}, x)`, VARS)
  for (const x of POINTS) {
    const got = valueOf(result.symbolic, { ...SCOPE, x })
    const want = valueOf(reduced.symbolic, { ...SCOPE, x })
    assert.ok(
      got !== undefined && want !== undefined && agrees(got, want),
      `${result.symbolic} at ${x}`,
    )
  }
})

test('a wrong derivative of an ordinary expression is reported as a mismatch', () => {
  assert.ok(derivativeMismatch('x^2', '2*x + 1'))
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

test('diff of sinh(x) is cosh(x), not a refusal', () => {
  const shown = calculate('diff(sinh(x), x)', {}).symbolic
  assert.ok(agrees(valueAtHalf(shown) ?? NaN, Math.cosh(0.5)), shown)
})

test('solve of sinh(x)=1 shows x = asinh(1), not a math.js error', () => {
  const { roots } = calculate('solve(sinh(x) = 1, x)', {}, false)
  assert.ok(
    roots?.some((root) => agrees(root, Math.asinh(1))),
    `roots ${roots}`,
  )
})

// each function with an inner expression that keeps every sample away from its poles
const HYPERBOLIC_CALLS = fc.tuple(
  fc.constantFrom('sinh', 'cosh', 'tanh', 'sec', 'csc', 'cot', 'asinh'),
  fc.constantFrom('x', '2*x', 'x + 1', '0.5*x - 0.3'),
)

test('diff of a hyperbolic or reciprocal call agrees with a central difference', () => {
  fc.assert(
    fc.property(HYPERBOLIC_CALLS, ([fn, inner]) => {
      const input = `${fn}(${inner})`
      const result = resultOf(`diff(${input}, x)`)
      assert.ok(result, `diff(${input}) is refused`)
      const mismatch = derivativeMismatch(input, result.symbolic)
      assert.ok(!mismatch, mismatch)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the integral of cosh(x) from 0 to 1 is sinh(1)', () => {
  assert.ok(agrees(Number(calculate('integrate(cosh(x), x, 0, 1)', {}).numeric), Math.sinh(1)))
})

test('the limit of sinh(x)/x at 0 is 1', () => {
  assert.ok(agrees(Number(calculate('limit(sinh(x)/x, x, 0)', {}).numeric), 1))
})

test('solve of cosh(x)=2 includes x = acosh(2)', () => {
  const { roots } = calculate('solve(cosh(x) = 2, x)', {}, false)
  assert.ok(
    roots?.some((root) => agrees(root, Math.acosh(2))),
    `roots ${roots}`,
  )
})

test('solve of cosh(x)=2 shows acosh, which math.js reads back', () => {
  const { symbolic } = calculate('solve(cosh(x) = 2, x)', {})
  assert.ok(symbolic.includes('acosh(2)') && !symbolic.includes('arcosh'), symbolic)
})

test('solve of sec(x)=2 in radians includes x = pi/3', () => {
  const { roots } = calculate('solve(sec(x) = 2, x)', {}, false)
  assert.ok(
    roots?.some((root) => agrees(root, Math.PI / 3)),
    `roots ${roots}`,
  )
})

test('the sec, csc and cot of a degree input read in degrees in degree mode', () => {
  assert.ok(agrees(Number(calculate('sec(60)', {}, false, 'deg').numeric), 2))
  assert.ok(agrees(Number(calculate('csc(30)', {}, false, 'deg').numeric), 2))
  assert.ok(agrees(Number(calculate('cot(45)', {}, false, 'deg').numeric), 1))
})

test(
  'the definite integral of abs(x) from -1 to 2 is 5/2, not a refusal',
  { todo: 'a definite integral across the kink of abs with a negative lower bound is refused' },
  () => {
    const shown = calculate('integrate(abs(x), x, -1, 2)', {}).numeric
    assert.ok(agrees(Number(shown), 2.5), shown)
  },
)
