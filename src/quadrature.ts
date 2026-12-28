/** A value of the integrand, or undefined where it is not a finite number. */
export type Integrand = (x: number) => number | undefined

// the nodes stop where their weights are negligible, and two step sizes must agree
const SPAN = 3.2
const STEPS = [1 / 32, 1 / 64] as const
const TOLERANCE = 1e-9
// about fifty ulps of the pieces' mass: the rounding of a sum of pieces that cancel
const ROUNDING = 1e-14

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

// ponytail: a uniform scan cannot see a feature about two cells wide or narrower (a box that falls between
// grid points reads as 0), a narrow smooth peak, or a box far off on an infinite range; no point sampling
// rules those out. Upgrade: refine wherever the scan is unsure.
const GRID = 2 ** 15
const MAX_JUMPS = 64
const JUMP_RATIO = 8

/**
 * The residual of `f` from the smooth trend across the cell [lo, hi]: zero at `lo`, and sloping by `trend`
 * over the cell. Off a jump the residual stays near zero; past a jump it sits about the jump's size away.
 */
function cellResidual(
  f: Integrand,
  [lo, hi]: readonly [number, number],
  start: number,
  trend: number,
): (x: number) => number | undefined {
  const slope = trend / (hi - lo)
  return (x) => {
    const y = value(f, x)
    return y === undefined ? undefined : y - start - slope * (x - lo)
  }
}

/**
 * The jump inside the cell [lo, hi], bisected down to adjacent doubles, as the two points either side of
 * it. The residual tells the sides apart even where the smooth part changes more than the jump does.
 * Undefined when `f` is undefined inside the cell, or when the residual grows as the cell shrinks (a
 * pole, not a jump).
 */
function locateJump(
  residual: (x: number) => number | undefined,
  lo: number,
  hi: number,
): [number, number] | undefined {
  const deviation = residual(hi)
  if (deviation === undefined) return undefined
  const size = Math.abs(deviation)
  let residualLo = 0
  let residualHi = deviation
  for (;;) {
    const mid = lo + (hi - lo) / 2
    if (mid <= lo || mid >= hi) break
    const residualMid = residual(mid)
    if (residualMid === undefined) return undefined
    if (Math.abs(residualMid) > size / 2) {
      hi = mid
      residualHi = residualMid
    } else {
      lo = mid
      residualLo = residualMid
    }
  }
  return Math.abs(residualHi - residualLo) <= 2 * size ? [lo, hi] : undefined
}

/**
 * The jumps of `f` over [a, b], in order, each as the two adjacent points either side of it. A grid cell
 * is a jump when its change departs from the trend of its neighbours' changes by more than their own
 * curvature: a small jump on a steep smooth part shows up against the trend, not against its raw size.
 * Undefined when there are too many cells to split on.
 */
function findJumps(f: Integrand, a: number, b: number): [number, number][] | undefined {
  const at = (i: number) => (i === GRID ? b : a + ((b - a) * i) / GRID)
  const values = Array.from({ length: GRID + 1 }, (_, i) => value(f, at(i)))
  const change = (i: number): number | undefined => {
    if (i < 0 || i >= GRID) return undefined
    const p = values[i]
    const q = values[i + 1]
    return p === undefined || q === undefined ? undefined : q - p
  }
  const jumps: [number, number][] = []
  let flagged = 0
  for (let i = 0; i < GRID; i++) {
    const p = values[i]
    const q = values[i + 1]
    const around = neighbourChanges(change, i)
    if (p === undefined || q === undefined || around === undefined) continue
    const trend = (around.before + around.after) / 2
    const deviation = q - p - trend
    const curvature = Math.abs(around.after - around.before) / 2
    if (Math.abs(deviation) <= TOLERANCE * (1 + Math.max(Math.abs(p), Math.abs(q)))) continue
    if (Math.abs(deviation) <= JUMP_RATIO * curvature) continue
    if (++flagged > MAX_JUMPS) return undefined
    const jump = locateJump(cellResidual(f, [at(i), at(i + 1)], p, trend), at(i), at(i + 1))
    if (jump) jumps.push(jump)
  }
  return jumps
}

/**
 * The changes either side of cell `i`. A side that falls off the grid, or where `f` is undefined, is
 * extended from the other side as a straight line of changes, so an edge at the end of the range still
 * stands out against the smooth part beside it.
 */
function neighbourChanges(
  change: (i: number) => number | undefined,
  i: number,
): { before: number; after: number } | undefined {
  let before = change(i - 1)
  let after = change(i + 1)
  if (before === undefined && after !== undefined) before = 2 * after - (change(i + 2) ?? after)
  if (after === undefined && before !== undefined) after = 2 * before - (change(i - 2) ?? before)
  return before === undefined || after === undefined ? undefined : { before, after }
}

/** The finite range [a, b] cut at the jumps, as the pieces between them. */
function piecesBetween(
  a: number,
  b: number,
  jumps: readonly [number, number][],
): [number, number][] {
  const pieces: [number, number][] = []
  let start = a
  for (const [lo, hi] of jumps) {
    pieces.push([start, lo])
    start = hi
  }
  pieces.push([start, b])
  return pieces.filter(([l, r]) => r > l)
}

/**
 * The integral over the finite [a, b], split at its jumps. The two step sizes are compared once over the
 * whole range: a smooth integrand split at its inflection points has pieces that cancel to near 0, and
 * judging each piece by its own size would reject rounding error that is tiny against the total. Each
 * piece adds its own rounding, which a small total can hide, so the rounding is judged against the mass
 * of the pieces too.
 */
function finiteIntegral(f: Integrand, a: number, b: number): number | undefined {
  const jumps = findJumps(f, a, b)
  if (jumps === undefined) return undefined
  let total = 0
  let mass = 0
  let disagreement = 0
  for (const [l, r] of piecesBetween(a, b, jumps)) {
    const [coarse, fine] = STEPS.map((h) => sumAt(f, l, r, h))
    if (coarse === undefined || fine === undefined) return undefined
    total += fine
    mass += Math.abs(fine)
    disagreement += Math.abs(fine - coarse)
  }
  const allowed = TOLERANCE * (1 + Math.abs(total)) + ROUNDING * mass
  return disagreement > allowed ? undefined : total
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
