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

/** A value of `f` at `x`, or undefined where it is not a finite number. */
function value(f: Integrand, x: number): number | undefined {
  const y = f(x)
  return y === undefined || !Number.isFinite(y) ? undefined : y
}

/** The tanh-sinh integral over [a, b], or undefined when the two step sizes do not agree on it. */
function smoothIntegral(f: Integrand, a: number, b: number): number | undefined {
  const [coarse, fine] = STEPS.map((h) => sumAt(f, a, b, h))
  if (coarse === undefined || fine === undefined) return undefined
  if (Math.abs(fine - coarse) > TOLERANCE * (1 + Math.abs(fine))) return undefined
  return fine
}

// ponytail: a uniform scan cannot see a feature narrower than a cell, a narrow smooth peak, or a box far
// off on an infinite range; no point sampling rules those out. Upgrade: refine wherever the scan is unsure.
const GRID = 2 ** 15
const MAX_JUMPS = 64
const JUMP_RATIO = 8

/**
 * The jump of `f` inside the cell [lo, hi], bisected down to adjacent doubles, as the two points either
 * side of it. Undefined when `f` is undefined inside the cell, or when the gap grows as the cell shrinks
 * (a pole, not a jump).
 */
function locateJump(
  f: Integrand,
  lo: number,
  hi: number,
  vLo: number,
  vHi: number,
): [number, number] | undefined {
  const gap = Math.abs(vHi - vLo)
  for (;;) {
    const mid = lo + (hi - lo) / 2
    if (mid <= lo || mid >= hi) break
    const vMid = value(f, mid)
    if (vMid === undefined) return undefined
    if (Math.abs(vMid - vLo) >= Math.abs(vHi - vMid)) {
      hi = mid
      vHi = vMid
    } else {
      lo = mid
      vLo = vMid
    }
  }
  return Math.abs(vHi - vLo) <= 2 * gap ? [lo, hi] : undefined
}

/**
 * The jumps of `f` over [a, b], in order, each as the two adjacent points either side of it. A grid cell
 * is a jump when its change stands out against the changes of its neighbours. Undefined when there are
 * too many cells to split on.
 */
function findJumps(f: Integrand, a: number, b: number): [number, number][] | undefined {
  const at = (i: number) => (i === GRID ? b : a + ((b - a) * i) / GRID)
  const values = Array.from({ length: GRID + 1 }, (_, i) => value(f, at(i)))
  const change = (i: number) => {
    const p = values[i]
    const q = values[i + 1]
    return p === undefined || q === undefined ? 0 : Math.abs(q - p)
  }
  const jumps: [number, number][] = []
  let flagged = 0
  for (let i = 0; i < GRID; i++) {
    const p = values[i]
    const q = values[i + 1]
    if (p === undefined || q === undefined) continue
    const d = Math.abs(q - p)
    const neighbours = Math.max(i > 0 ? change(i - 1) : 0, i + 1 < GRID ? change(i + 1) : 0)
    if (d <= TOLERANCE * (1 + Math.max(Math.abs(p), Math.abs(q)))) continue
    if (d <= JUMP_RATIO * neighbours) continue
    if (++flagged > MAX_JUMPS) return undefined
    const jump = locateJump(f, at(i), at(i + 1), p, q)
    if (jump) jumps.push(jump)
  }
  return jumps
}

/** The integral over the finite [a, b], split at its jumps; undefined when a piece does not settle. */
function finiteIntegral(f: Integrand, a: number, b: number): number | undefined {
  const jumps = findJumps(f, a, b)
  if (jumps === undefined) return undefined
  if (jumps.length === 0) return smoothIntegral(f, a, b)
  const pieces: [number, number][] = []
  let start = a
  for (const [lo, hi] of jumps) {
    pieces.push([start, lo])
    start = hi
  }
  pieces.push([start, b])
  let total = 0
  for (const [l, r] of pieces) {
    if (r <= l) continue
    const part = smoothIntegral(f, l, r)
    if (part === undefined) return undefined
    total += part
  }
  return total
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
