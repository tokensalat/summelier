import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { integral } from '../src/quadrature.ts'

// one fixed seed for every property, so CI generates the same values on every run
const SEED = propertySeed(20261229)
const RUNS = propertyRuns(150)

const coefficient = fc.integer({ min: -3, max: 3 })
const polynomial = fc.array(coefficient, { minLength: 1, maxLength: 5 })
const bound = fc.integer({ min: -100, max: 100 }).map((n) => n / 10)

// the value of the polynomial with these coefficients, highest power first
const evaluate = (coefficients: readonly number[], x: number) =>
  coefficients.reduce((sum, c) => sum * x + c, 0)
// its antiderivative, evaluated at x
const antiderivative = (coefficients: readonly number[], x: number) =>
  coefficients.reduce(
    (sum, c, i) => sum + (c * x ** (coefficients.length - i)) / (coefficients.length - i),
    0,
  )

test('the integral of a polynomial over a finite range is its antiderivative difference', () => {
  fc.assert(
    fc.property(polynomial, bound, bound, (coefficients, a, b) => {
      const want = antiderivative(coefficients, b) - antiderivative(coefficients, a)
      const got = integral((x) => evaluate(coefficients, x), a, b)
      const scale = Math.max(1, Math.abs(want), ...coefficients.map(Math.abs))
      assert.ok(
        got !== undefined && Math.abs(got - want) <= 1e-7 * scale,
        `got ${got} want ${want}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// large amplitudes make the rounding of each split piece big in absolute terms, even where f is smooth
test('a large-amplitude sine over a finite range has its antiderivative difference', () => {
  const amplitude = fc.constantFrom(1e6, 1e8, 1e10)
  const frequency = fc.integer({ min: 1, max: 3 })
  const upper = fc.integer({ min: 10, max: 500 }).map((n) => n / 10)
  fc.assert(
    fc.property(amplitude, frequency, upper, (A, k, b) => {
      const want = (A * (1 - Math.cos(k * b))) / k
      const got = integral((x) => A * Math.sin(k * x), 0, b)
      assert.ok(
        got !== undefined && Math.abs(got - want) <= 1e-8 * Math.max(1, Math.abs(want)),
        `got ${got} want ${want} for ${A} sin(${k}x) on [0, ${b}]`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('large-amplitude sines over longer ranges keep their values', () => {
  const cases: [number, number, number][] = [
    [1e8, 20, 5],
    [1e8, 10, 10],
    [1e10, 1, 50],
  ]
  for (const [A, k, b] of cases) {
    const want = (A * (1 - Math.cos(k * b))) / k
    const got = integral((x) => A * Math.sin(k * x), 0, b)
    assert.ok(
      got !== undefined && Math.abs(got - want) <= 1e-8 * Math.max(1, Math.abs(want)),
      `got ${got} want ${want} for ${A} sin(${k}x) on [0, ${b}]`,
    )
  }
})

// the pieces add up to about 3e5 in size while the total is about 0.12, so the rounding of the split shows
test('a large sine that nearly cancels over its range keeps its small total', () => {
  const got = integral((x) => 1e6 * Math.sin(13 * x), 0, 5.8)
  const want = (1e6 * (1 - Math.cos(13 * 5.8))) / 13
  assert.ok(got !== undefined && Math.abs(got - want) <= 1e-8, `got ${got} want ${want}`)
})

test('reversing the bounds negates the integral', () => {
  fc.assert(
    fc.property(polynomial, bound, bound, (coefficients, a, b) => {
      const f = (x: number) => evaluate(coefficients, x)
      const forward = integral(f, a, b)
      const backward = integral(f, b, a)
      assert.ok(forward !== undefined && backward !== undefined)
      assert.ok(Math.abs(forward + backward) <= 1e-9 * Math.max(1, Math.abs(forward)))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a decaying exponential has the area 1/k from its start to infinity', () => {
  fc.assert(
    fc.property(fc.constantFrom(0.5, 1, 2, 5), bound, (k, start) => {
      const got = integral((x) => Math.exp(-k * (x - start)), start, Infinity)
      assert.ok(got !== undefined && Math.abs(got - 1 / k) <= 1e-9 / k, `got ${got} for k ${k}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a Gaussian over the whole line has the area sqrt(pi / a)', () => {
  fc.assert(
    fc.property(fc.constantFrom(0.25, 0.5, 1, 2, 4), (a) => {
      const got = integral((x) => Math.exp(-a * x * x), -Infinity, Infinity)
      assert.ok(got !== undefined && Math.abs(got - Math.sqrt(Math.PI / a)) <= 1e-9)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a finite range with a box of width at least 1e-4 of it, both edges inside, at any height
const boxInRange = fc
  .record({
    ends: fc.uniqueArray(bound, { minLength: 2, maxLength: 2 }),
    fraction: fc.oneof(
      fc.double({ min: 1.001e-4, max: 1e-3, noNaN: true }),
      fc.double({ min: 1e-3, max: 0.9, noNaN: true }),
    ),
    position: fc.double({ min: 0, max: 1, noNaN: true }),
    height: fc
      .integer({ min: -100, max: 100 })
      .filter((n) => n !== 0)
      .map((n) => n / 10),
  })
  .map(({ ends, fraction, position, height }) => {
    const [a, b] = ends.toSorted((x, y) => x - y) as [number, number]
    const width = fraction * (b - a)
    const left = a + position * (b - a - width)
    const right = left + width
    const box = (x: number) => (x > left && x < right ? height : 0)
    return { a, b, left, right, height, box, area: height * (right - left) }
  })

const close = (got: number | undefined, want: number) =>
  got !== undefined && Math.abs(got - want) <= 1e-8 * Math.max(1, Math.abs(want))

test('a narrow box inside the range integrates to height times width, wherever it lies', () => {
  fc.assert(
    fc.property(boxInRange, ({ a, b, left, right, box, area }) => {
      const got = integral(box, a, b)
      assert.ok(close(got, area), `got ${got} want ${area} for [${left}, ${right}]`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('reversing the bounds of a box integral negates it', () => {
  fc.assert(
    fc.property(boxInRange, ({ a, b, box, area }) => {
      const got = integral(box, b, a)
      assert.ok(close(got, -area), `got ${got} want ${-area}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a box added to a smooth integrand adds its area', () => {
  fc.assert(
    fc.property(
      boxInRange.filter(({ height }) => Math.abs(height) >= 1),
      ({ a, b, box, area }) => {
        const got = integral((x) => Math.cos(x) + box(x), a, b)
        const want = Math.sin(b) - Math.sin(a) + area
        assert.ok(close(got, want), `got ${got} want ${want}`)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

// smooth parts whose change from one point to the next can dwarf the height of a box or step
const steep = fc.constantFrom(
  { f: (x: number) => x ** 3, F: (x: number) => x ** 4 / 4 },
  { f: Math.sinh, F: Math.cosh },
  { f: Math.exp, F: Math.exp },
  { f: (x: number) => 10 * x, F: (x: number) => 5 * x * x },
)

test('a box added to a steep smooth integrand adds its area', () => {
  fc.assert(
    fc.property(
      steep,
      boxInRange.filter(({ height }) => Math.abs(height) >= 1),
      ({ f, F }, { a, b, left, right, box, area }) => {
        const got = integral((x) => f(x) + box(x), a, b)
        const want = F(b) - F(a) + area
        assert.ok(close(got, want), `got ${got} want ${want} for [${left}, ${right}]`)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a step added to a steep smooth integrand adds its area', () => {
  fc.assert(
    fc.property(
      steep,
      fc.uniqueArray(bound, { minLength: 3, maxLength: 3 }),
      ({ f, F }, points) => {
        const [a, c, b] = points.toSorted((x, y) => x - y) as [number, number, number]
        const got = integral((x) => f(x) + (x > c ? 1 : 0), a, b)
        const want = F(b) - F(a) + b - c
        assert.ok(close(got, want), `got ${got} want ${want} for a step at ${c}`)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('boxes and steps far up a steep curve are not lost', () => {
  const box = (x: number, centre: number, half: number) => (Math.abs(x - centre) < half ? 1 : 0)
  const cases: [(x: number) => number, number][] = [
    [(x) => x ** 3 + box(x, 9, 0.01), 0.02],
    [(x) => x ** 3 + 0.5 * box(x, 8, 0.01), 0.01],
    [(x) => x ** 3 + box(x, 8, 0.02), 0.04],
    [(x) => x ** 3 + (x > 9 ? 1 : 0), 1],
    [(x) => Math.sinh(x) + box(x, 9, 0.005), 0.01],
  ]
  for (const [f, want] of cases) {
    const got = integral(f, -10, 10)
    assert.ok(close(got, want), `got ${got} want ${want}`)
  }
})

test('a step inside the range integrates to the length before the jump', () => {
  fc.assert(
    fc.property(fc.uniqueArray(bound, { minLength: 3, maxLength: 3 }), (points) => {
      const [a, c, b] = points.toSorted((x, y) => x - y) as [number, number, number]
      const got = integral((x) => (x < c ? 1 : 0), a, b)
      assert.ok(close(got, c - a), `got ${got} want ${c - a}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a pole inside the range leaves the integral without a value', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 50, max: 950 }).map((n) => n / 1000),
      fc.constantFrom(
        (d: number) => 1 / d,
        (d: number) => 1 / Math.abs(d),
        (d: number) => 1 / (d * d),
      ),
      (c, pole) => {
        assert.equal(
          integral((x) => pole(x - c), 0, 1),
          undefined,
          `pole at ${c}`,
        )
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a clean box of width 1e-4 at 0.3 has area 1e-4 on [0, 1], not 0', () => {
  const got = integral((x) => (Math.abs(x - 0.3) < 5e-5 ? 1 : 0), 0, 1)
  assert.ok(got !== undefined && Math.abs(got - 1e-4) <= 1e-9, `got ${got}`)
})

test(
  'an integrable 1/sqrt singularity at the upper end of the range has its value',
  {
    todo: 'near 1 the doubles are 1.1e-16 apart, so the two step sizes disagree and the value is undefined',
  },
  () => {
    const got = integral((x) => 1 / Math.sqrt(1 - x), 0, 1)
    assert.ok(got !== undefined && Math.abs(got - 2) <= 1e-6, `got ${got}`)
  },
)
