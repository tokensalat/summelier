import type { Point, Sampler } from './graph.ts'

export type SpecialKind = 'zero' | 'minimum' | 'maximum' | 'intersection'

export interface SpecialPoint {
  kind: SpecialKind
  x: number
  y: number
  /** the curve the point is on: its index in the list given to findSpecialPoints */
  curve: number
  /** the second curve of an intersection, by the same index */
  other?: number
}

/** The part of the graph that is searched: its x and y range, and how many columns are sampled across x. */
export interface SpecialView {
  x0: number
  x1: number
  y0: number
  y1: number
  columns: number
}

/** A curve with more points than this in view is dropped whole: a dense curve would only clutter the plot. */
export const MAX_POINTS_PER_CURVE = 20

/** Relative to the largest value in view: a difference this small is rounding noise, not a zero. */
const NOISE = 1e-12
/** Relative to the view's height: a value this close to 0 is 0, far below what one pixel shows. */
const FLAT = 1e-6
/** A continuous zero or extremum flattens to a fraction this small of its sample step, a pole or jump does not. */
const CONTINUOUS = 0.2
/**
 * Sign changes and turns, poles included, before any is refined: a curve with more is too dense to search
 * within the time it takes. Far above MAX_POINTS_PER_CURVE, since most of these are poles and are dropped.
 */
const MAX_CANDIDATES = 200
/** The tiny step, as a fraction of the sample step, at which continuity is measured. */
const TINY = 1e-5
const BISECTIONS = 200
// each step shrinks the interval by INVERSE_PHI: 100 steps reach a turn to float precision, and the loop stops
// earlier once the interval can no longer shrink
const GOLDEN_STEPS = 100
/** Decimals of up to this many digits tried in place of a found turn: a cusp at 2.5 or 1.2345678 is marked there, not beside it. */
const SNAP_DIGITS = 15
const INVERSE_PHI = (Math.sqrt(5) - 1) / 2

type Fn = (x: number) => number

interface Curve {
  curve: number
  at: Sampler
  xs: readonly number[]
  ys: readonly number[]
}

/** How small a value, or a difference of values, must be to read as 0 in this view. */
interface Tolerance {
  /** a difference this small, going nowhere, is rounding noise */
  noise: number
  /** a value this small is 0 itself */
  flat: number
}

const toleranceOf = (view: SpecialView): Tolerance => ({
  noise: NOISE * Math.max(Math.abs(view.y0), Math.abs(view.y1)),
  flat: FLAT * (view.y1 - view.y0),
})

const sampleXs = (view: SpecialView): number[] =>
  Array.from(
    { length: view.columns + 1 },
    (_, i) => view.x0 + ((view.x1 - view.x0) * i) / view.columns,
  )

/** A value to minimise: where the curve is not drawn it can never be the least. */
const least = (value: number) => (Number.isFinite(value) ? value : Number.POSITIVE_INFINITY)

/** The short decimals of x, roundest first: x itself last, so an equal value keeps the rounder one. */
function roundings(x: number): number[] {
  const digits = Array.from({ length: SNAP_DIGITS }, (_, i) => Number(x.toPrecision(i + 1)))
  return [...new Set(digits), x]
}

/**
 * The x in (lo, hi) where a value that is not drawn is never least, by golden-section search, then snapped
 * to a rounder x in the interval that is no greater: a sharp turn at 0 or 2.5 is marked there, not beside it.
 * Limit: it assumes one turn in the two sample steps around the point; two turns that close are refined to one.
 */
function leastAt(value: Fn, lo: number, hi: number): number {
  let [a, b] = [lo, hi]
  let c = b - INVERSE_PHI * (b - a)
  let d = a + INVERSE_PHI * (b - a)
  let [vc, vd] = [least(value(c)), least(value(d))]
  for (let i = 0; i < GOLDEN_STEPS; i++) {
    const width = b - a
    if (vc <= vd) {
      ;[b, d, vd] = [d, c, vc]
      c = b - INVERSE_PHI * (b - a)
      vc = least(value(c))
    } else {
      ;[a, c, vc] = [c, d, vd]
      d = a + INVERSE_PHI * (b - a)
      vd = least(value(d))
    }
    if (b - a >= width) break
  }
  return snapped(value, lo, hi, (a + b) / 2)
}

/** The candidate in [lo, hi] with the least value, zero included; an equal value keeps the earlier, rounder one. */
function snapped(value: Fn, lo: number, hi: number, x: number): number {
  const candidates = [...(lo < 0 && hi > 0 ? [0] : []), ...roundings(x)]
  const inside = candidates.filter((c) => c >= lo && c <= hi)
  return inside.reduce((best, c) => (least(value(c)) < least(value(best)) ? c : best), inside[0])
}

/** The x between lo and hi, where the sign of g changes, by bisection. */
function bisect(g: Fn, lo: number, hi: number): number {
  let [a, b] = [lo, hi]
  const sign = Math.sign(g(a))
  for (let i = 0; i < BISECTIONS; i++) {
    const mid = a + (b - a) / 2
    if (mid <= a || mid >= b) break
    const value = g(mid)
    if (value === 0) return mid
    if (Math.sign(value) === sign) a = mid
    else b = mid
  }
  return a + (b - a) / 2
}

interface Side {
  /** how far the value moves at a tiny step from x, in absolute terms */
  near: number
  /** the value at one sample step from x, less the value at x, signed */
  far: number
}

/** Both sides of x, or undefined where the curve is not drawn at x or next to it. */
function sidesOf(g: Fn, x: number, step: number): { centre: number; sides: Side[] } | undefined {
  const centre = g(x)
  const sides = [-1, 1].map((direction) => ({
    near: Math.abs(g(x + direction * step * TINY) - centre),
    far: g(x + direction * step) - centre,
  }))
  const drawn = Number.isFinite(centre) && sides.every((s) => Number.isFinite(s.near + s.far))
  return drawn ? { centre, sides } : undefined
}

/**
 * A zero at x: the value is 0 there, and on each side it moves away from 0 across a sample step, and
 * settles towards 0 as the step narrows. A flat stretch or a jump fails one of those.
 */
function isZero(g: Fn, x: number, step: number, tol: Tolerance): boolean {
  const shape = sidesOf(g, x, step)
  if (!shape || Math.abs(shape.centre) > tol.flat) return false
  return shape.sides.every(
    (s) => Math.abs(s.far) > tol.noise && s.near <= CONTINUOUS * Math.abs(s.far),
  )
}

/** A strict extremum at x in `direction` (1 for a minimum, -1 for a maximum): both sides move away from the value there. */
function isExtremum(f: Fn, x: number, step: number, tol: Tolerance, direction: 1 | -1): boolean {
  const shape = sidesOf(f, x, step)
  if (!shape || Math.abs(shape.centre) <= tol.flat) return false
  return shape.sides.every(
    (s) => direction * s.far > tol.noise && s.near <= CONTINUOUS * Math.abs(s.far),
  )
}

/** Whether the middle of three samples is a turn: a minimum (direction 1) or a maximum (direction -1). */
const isTurn = (left: number, here: number, right: number, direction: 1 | -1) =>
  direction === 1 ? left > here && here <= right : left < here && here >= right

/**
 * How many sample steps a curve changes sign at, or turns at. Each is a place a zero or an extremum may be,
 * so a curve with too many is too dense to mark, and is dropped before anything is refined.
 */
function turnCount(ys: readonly number[]): number {
  let count = 0
  for (let i = 0; i + 1 < ys.length; i++) if (ys[i] * ys[i + 1] < 0) count++
  for (let i = 1; i + 1 < ys.length; i++) {
    const [left, here, right] = [ys[i - 1], ys[i], ys[i + 1]]
    if (isTurn(left, here, right, 1) || isTurn(left, here, right, -1)) count++
  }
  return count
}

/** The x where g crosses zero between samples, or touches it at a sample, before they are checked. */
function zeroCandidates(g: Fn, xs: readonly number[], ys: readonly number[]): number[] {
  const crossings: number[] = []
  const touches: number[] = []
  const magnitudes = ys.map(Math.abs)
  for (let i = 0; i + 1 < xs.length; i++) {
    if (ys[i] * ys[i + 1] < 0) crossings.push(bisect(g, xs[i], xs[i + 1]))
  }
  for (let i = 1; i + 1 < xs.length; i++) {
    if (isTurn(magnitudes[i - 1], magnitudes[i], magnitudes[i + 1], 1)) {
      touches.push(leastAt((x) => Math.abs(g(x)), xs[i - 1], xs[i + 1]))
    }
  }
  return [...crossings, ...touches]
}

/** Drops a candidate that lies within one sample step of the one before it, so a zero found twice is listed once. */
function unique(xs: readonly number[], step: number): number[] {
  return [...xs].sort((a, b) => a - b).filter((x, i, sorted) => i === 0 || x - sorted[i - 1] > step)
}

/** The zeros of g over the samples, each one checked for a pole, a jump or a flat stretch. */
function zerosOf(g: Fn, xs: readonly number[], ys: readonly number[], tol: Tolerance): number[] {
  const step = xs[1] - xs[0]
  const candidates = zeroCandidates(g, xs, ys).filter((x) => isZero(g, x, step, tol))
  return unique(candidates, step)
}

/** The extrema of f over the samples, as minima (direction 1) or maxima (direction -1). */
function extremaOf(
  f: Fn,
  xs: readonly number[],
  ys: readonly number[],
  tol: Tolerance,
  direction: 1 | -1,
): number[] {
  const step = xs[1] - xs[0]
  const found: number[] = []
  for (let i = 1; i + 1 < xs.length; i++) {
    const [left, here, right] = [ys[i - 1], ys[i], ys[i + 1]]
    if (!isTurn(left, here, right, direction)) continue
    const x = leastAt((v) => direction * f(v), xs[i - 1], xs[i + 1])
    // a pole's value is unbounded, so it can never be as large as its samples are
    const bound = 2 * Math.max(Math.abs(left), Math.abs(here), Math.abs(right))
    if (Math.abs(f(x)) <= bound && isExtremum(f, x, step, tol, direction)) found.push(x)
  }
  return unique(found, step)
}

const inView = (p: SpecialPoint, view: SpecialView) =>
  p.x >= view.x0 && p.x <= view.x1 && p.y >= view.y0 && p.y <= view.y1

/**
 * Drops the zeros and extrema of a curve when it has too many in view, and the crossings of a pair when it
 * has too many, so a dense curve does not take a simple one's marks with it.
 */
function withinCap(points: readonly SpecialPoint[]): SpecialPoint[] {
  const groupOf = (p: SpecialPoint) =>
    p.other === undefined ? `curve ${p.curve}` : `pair ${p.curve} ${p.other}`
  const counts = new Map<string, number>()
  for (const p of points) counts.set(groupOf(p), (counts.get(groupOf(p)) ?? 0) + 1)
  return points.filter((p) => (counts.get(groupOf(p)) ?? 0) <= MAX_POINTS_PER_CURVE)
}

function pointsOf(curve: Curve, tol: Tolerance): SpecialPoint[] {
  const { at, xs, ys, curve: index } = curve
  if (turnCount(ys) > MAX_CANDIDATES) return []
  const zeros = zerosOf(at, xs, ys, tol).map((x) => ({
    kind: 'zero' as const,
    x,
    y: 0,
    curve: index,
  }))
  const minima = extremaOf(at, xs, ys, tol, 1).map((x) => ({
    kind: 'minimum' as const,
    x,
    y: at(x),
    curve: index,
  }))
  const maxima = extremaOf(at, xs, ys, tol, -1).map((x) => ({
    kind: 'maximum' as const,
    x,
    y: at(x),
    curve: index,
  }))
  return [...zeros, ...minima, ...maxima]
}

function crossingsOf(first: Curve, second: Curve, tol: Tolerance): SpecialPoint[] {
  const g: Fn = (x) => first.at(x) - second.at(x)
  const ys = first.ys.map((y, i) => y - second.ys[i])
  if (turnCount(ys) > MAX_CANDIDATES) return []
  return zerosOf(g, first.xs, ys, tol).map((x) => ({
    kind: 'intersection' as const,
    x,
    y: first.at(x),
    curve: first.curve,
    other: second.curve,
  }))
}

/**
 * The zeros, minima, maxima and intersections of the curves in view, sampled one per pixel column. A curve
 * that is not drawn (undefined) is skipped, and keeps its index for the others.
 * Limit: two zeros or turns within one column are found as one, or missed.
 */
export function findSpecialPoints(
  curves: readonly (Sampler | undefined)[],
  view: SpecialView,
): SpecialPoint[] {
  const xs = sampleXs(view)
  const tol = toleranceOf(view)
  const sampled: Curve[] = curves.flatMap((at, curve) => {
    if (!at) return []
    return [{ curve, at, xs, ys: xs.map((x) => at(x)) }]
  })
  const own = sampled.flatMap((curve) => pointsOf(curve, tol))
  const crossings = sampled.flatMap((first, i) =>
    sampled.slice(i + 1).flatMap((second) => crossingsOf(first, second, tol)),
  )
  const inside = [...own, ...crossings].filter((p) => inView(p, view))
  return withinCap(inside).sort((a, b) => a.x - b.x)
}

/**
 * The mark nearest to a point, within `reach` in the same units. Marks no further than `tie` beyond the
 * nearest are tied, and a tie goes to the one after `after` in the list, so a repeated tap cycles them.
 */
export function nearestSpecial<T extends Pick<SpecialPoint, 'x' | 'y'>>(
  point: Point,
  marks: readonly T[],
  options: { reach: number; tie: number; after?: T },
): T | undefined {
  const distanceTo = (mark: T) => Math.hypot(mark.x - point[0], mark.y - point[1])
  const within = marks.filter((mark) => distanceTo(mark) <= options.reach)
  if (!within.length) return undefined
  const nearest = Math.min(...within.map(distanceTo))
  const tied = within.filter((mark) => distanceTo(mark) <= nearest + options.tie)
  const index = options.after === undefined ? -1 : tied.indexOf(options.after)
  return tied[(index + 1) % tied.length]
}

/** The nearest mark strictly beyond x in a direction, or none. */
export function neighbourSpecial<T extends Pick<SpecialPoint, 'x'>>(
  x: number,
  marks: readonly T[],
  direction: 1 | -1,
): T | undefined {
  const ahead = marks.filter((mark) => direction * (mark.x - x) > 0)
  return ahead.reduce<T | undefined>(
    (best, mark) => (!best || Math.abs(mark.x - x) < Math.abs(best.x - x) ? mark : best),
    undefined,
  )
}

const KIND_WORDS: Readonly<Record<SpecialKind, string>> = {
  zero: 'Zero',
  minimum: 'Minimum',
  maximum: 'Maximum',
  intersection: 'Intersection',
}

/** What a point is, in words, named after the curves it is on: `Zero of x^2`, `Intersection of x^2 and x`. */
export function specialName(kind: SpecialKind, curveNames: readonly string[]): string {
  return `${KIND_WORDS[kind]} of ${curveNames.join(' and ')}`
}
