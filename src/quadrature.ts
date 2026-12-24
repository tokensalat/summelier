/** A value of the integrand, or undefined where it is not a finite number. */
export type Integrand = (x: number) => number | undefined

// the nodes stop where their weights are negligible, and two step sizes must agree
const SPAN = 3.2
const STEPS = [1 / 32, 1 / 64] as const
const TOLERANCE = 1e-9

/**
 * The tanh-sinh sum over [a, b] at step h, or undefined when the integrand is not a finite number at an
 * interior node. The nodes that round onto an end are skipped: their weight is negligible there, and an
 * integrable end singularity such as 1/sqrt(x) at 0 is undefined only at that end.
 */
function sumAt(f: Integrand, a: number, b: number, h: number): number | undefined {
  const center = (a + b) / 2
  const half = (b - a) / 2
  const last = Math.round(SPAN / h)
  let sum = 0
  for (let k = -last; k <= last; k++) {
    const t = k * h
    const u = (Math.PI / 2) * Math.sinh(t)
    const weight = ((Math.PI / 2) * Math.cosh(t)) / Math.cosh(u) ** 2
    const point = center + half * Math.tanh(u)
    if (point === a || point === b) continue
    const value = f(point)
    if (value === undefined || !Number.isFinite(value)) return undefined
    sum += weight * value
  }
  return sum * h * half
}

/** The integral over the finite [a, b], or undefined when the two step sizes do not agree on it. */
function finiteIntegral(f: Integrand, a: number, b: number): number | undefined {
  const [coarse, fine] = STEPS.map((h) => sumAt(f, a, b, h))
  if (coarse === undefined || fine === undefined) return undefined
  if (Math.abs(fine - coarse) > TOLERANCE * (1 + Math.abs(fine))) return undefined
  return fine
}

/** `f` seen through a change of variable: `x(s)` with its derivative `jacobian(s)`. */
const mapped =
  (f: Integrand, x: (s: number) => number, jacobian: (s: number) => number): Integrand =>
  (s) => {
    const y = f(x(s))
    return y === undefined ? undefined : y * jacobian(s)
  }

/**
 * The integral of `f` from `lower` to `upper`, either bound possibly infinite. Undefined when it does
 * not settle to a finite value: a divergent integral, or one through a point where `f` is undefined.
 */
export function integral(f: Integrand, lower: number, upper: number): number | undefined {
  if (lower > upper) {
    const reversed = integral(f, upper, lower)
    return reversed === undefined ? undefined : -reversed
  }
  if (Number.isFinite(lower) && Number.isFinite(upper)) return finiteIntegral(f, lower, upper)
  if (lower === -Infinity && upper === Infinity)
    return finiteIntegral(
      mapped(
        f,
        (s) => s / (1 - s * s),
        (s) => (1 + s * s) / (1 - s * s) ** 2,
      ),
      -1,
      1,
    )
  if (Number.isFinite(lower) && upper === Infinity)
    return finiteIntegral(
      mapped(f, (s) => lower + s / (1 - s), tail),
      0,
      1,
    )
  if (lower === -Infinity && Number.isFinite(upper))
    return finiteIntegral(
      mapped(f, (s) => upper - s / (1 - s), tail),
      0,
      1,
    )
  return undefined
}

const tail = (s: number) => 1 / (1 - s) ** 2
