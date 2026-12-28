import {
  ConstantNode,
  FunctionNode,
  isBigNumber,
  isConstantNode,
  isFraction,
  isFunctionNode,
  isParenthesisNode,
  isSymbolNode,
  OperatorNode,
} from './math.ts'
import type { FunctionNode as FunctionCall, MathNode } from 'mathjs'
import { checkPointsFor, maskComments } from './cas.ts'
import {
  checkValues,
  expand,
  funcOf,
  hasEquation,
  ownedNames,
  parseAt,
  unknowns,
  type Vars,
} from './engine.ts'
import { radianText, translate, type Angle } from './degrees.ts'
import type { TypedText } from './percent.ts'
import { readOperators, readPrefixes } from './prefix.ts'

export type Point = [number, number]

export interface Curve {
  /** the independent variable: x, or the first free name if there is no x */
  x: string
  /** other free names; each becomes a slider */
  free: string[]
  at(x: number, params: Record<string, number>): number
}

/** A compiled plot: its variable, its sliders, and the code that evaluates it. */
interface Model {
  x: string
  free: string[]
  code: ReturnType<MathNode['compile']>
}

const EXACT_CONSTRUCTORS = ['fraction', 'bignumber']

/** The value of a closed subtree that is a Fraction, BigNumber as a number, or boolean; undefined otherwise. */
function foldedValueOf(node: MathNode): number | boolean | undefined {
  try {
    const value: unknown = node.evaluate()
    if (typeof value === 'boolean') return value
    return isFraction(value) || isBigNumber(value) ? Number(value) : undefined
  } catch {
    return undefined
  }
}

/** Text such as "1/2" is parsed by the call itself, so a call that may get text is kept and read as a number. */
const isTextual = (node: MathNode): boolean =>
  node.filter((n) => isConstantNode(n) && typeof n.value === 'string').length > 0

/** fraction(a, b) is a / b and a one-argument call is its argument: math.js throws when an exact value meets an inexact one. */
function lowerExactCall(call: FunctionCall, name: string): MathNode {
  const args = call.args.map(asNumbers)
  if (args.length === 1)
    return isTextual(args[0]) ? new FunctionNode('number', [new FunctionNode(name, args)]) : args[0]
  if (name === 'fraction' && args.length === 2) return new OperatorNode('/', 'divide', args)
  return new FunctionNode(name, args)
}

const RANDOM_FUNCTIONS = ['random', 'randomInt', 'pickRandom']

/** A random function draws a new value on each evaluation, so a subtree that calls one is never folded. */
const drawsRandom = (node: MathNode): boolean =>
  node.filter((n) => isSymbolNode(n) && RANDOM_FUNCTIONS.includes(n.name)).length > 0

/** A closed Fraction, BigNumber or boolean becomes a constant; an exact call with variables becomes plain arithmetic. */
function asNumbers(node: MathNode): MathNode {
  if (unknowns(node).length === 0 && !drawsRandom(node)) {
    const value = foldedValueOf(node)
    if (value !== undefined) return new ConstantNode(value)
  }
  if (isFunctionNode(node) && isSymbolNode(node.fn) && EXACT_CONSTRUCTORS.includes(node.fn.name))
    return lowerExactCall(node, node.fn.name)
  return node.map(asNumbers)
}

/** `variable` is the x when it is among `names`; otherwise the first name, or `variable` if there is none. */
function modelOf(node: MathNode, names: string[], variable: string): Model {
  const x = names.includes(variable) ? variable : (names[0] ?? variable)
  return { x, free: names.filter((n) => n !== x), code: asNumbers(node).compile() }
}

/** The value at `scope`; undefined when math.js throws on it. */
function valueOf(model: Model, scope: Record<string, number>): unknown {
  try {
    return model.code.evaluate(scope)
  } catch {
    return undefined
  }
}

function curveOf(model: Model): Curve {
  return {
    x: model.x,
    free: model.free,
    at(v, params) {
      const own = Object.fromEntries(model.free.map((name) => [name, params[name]]))
      const y = valueOf(model, { ...own, [model.x]: v })
      return typeof y === 'number' ? y : Number.NaN // complex results are simply not drawn
    },
  }
}

/** Evenly spaced x from -50 to 50, the range a plot is first looked at over. */
const LINEAR_SAMPLES = Array.from({ length: 401 }, (_, i) => -50 + i * 0.25)
/** Log-spaced x either side of 0, from 1e-4 to 1e4, so a domain such as |x| <= 0.1 is reached too. */
const SCALE_SAMPLES = Array.from({ length: 81 }, (_, i) => 10 ** (-4 + i / 10)).flatMap((v) => [
  v,
  -v,
])

/** The x values a curve is tried at: the shared ranges, and points anchored on the constants of each source. */
function samplesOf(...srcs: readonly string[]): number[] {
  const anchored = srcs.flatMap((src) => checkPointsFor(parseAt(src)))
  return [...LINEAR_SAMPLES, ...SCALE_SAMPLES, ...anchored]
}

/** True when the curve has a number at some sample x, so the graph has something to draw for it. */
export function drawable(src: string): boolean {
  try {
    const curve = plan(src, {})
    return samplesOf(src).some((v) => Number.isFinite(curve.at(v, {})))
  } catch {
    return false
  }
}

const SAME_VALUE_TOLERANCE = 1e-9

/** Whether two curves take the same value at every sample x, however they are written. */
function sameCurve(first: string, second: string): boolean {
  const [f, g] = [plan(first, {}), plan(second, {})]
  return samplesOf(first, second).every((x) => {
    const [y, z] = [f.at(x, {}), g.at(x, {})]
    return (
      Object.is(y, z) ||
      Math.abs(y - z) <= SAME_VALUE_TOLERANCE * Math.max(Math.abs(y), Math.abs(z))
    )
  })
}

/** The curves with each one left out that an earlier one matches, so a result plots every curve once. */
export function distinctCurves(srcs: readonly string[]): string[] {
  return srcs.filter((src, i) => !srcs.slice(0, i).some((earlier) => sameCurve(earlier, src)))
}

/** The node inside any brackets around it: `(x)` is `x`, but `(f)` stays bracketed when f is a stored function. */
function unbracketed(node: MathNode, vars: Vars): MathNode {
  if (!isParenthesisNode(node)) return node
  const inner = unbracketed(node.content, vars)
  return isSymbolNode(inner) && funcOf(vars, inner.name) ? node : inner
}

/** A curve as math.js writes it, so `x^2`, `x ^ 2` and `(x^2)` are the same curve; the text itself when it does not parse. */
export function canonicalCurve(src: string, vars: Vars): string {
  try {
    return unbracketed(parseAt(src), vars).toString()
  } catch {
    return src
  }
}

// a constant is frozen to its value in a plot; these are the values that read as the names
const NAMED_CONSTANTS = new Map([
  [String(Math.PI), 'pi'],
  [String(Math.E), 'e'],
])

/** A curve as its label shows it: pi and e where a frozen constant is that value, so the label is the same number. */
export function curveLabel(src: string): string {
  return src.replace(
    /(?<![\w.])\d+\.\d+(?![\w.])/g,
    (digits) => NAMED_CONSTANTS.get(digits) ?? digits,
  )
}

/**
 * The source a curve is drawn from. A curve the user typed reads its trigonometric names in the angle setting,
 * except the names the user owns; a fixed one, a result already in radians, is drawn as it is.
 */
export function effectiveSource(
  curve: { readonly src: string; readonly fixed?: boolean },
  angle: Angle,
  vars: Vars = {},
): string {
  return effectiveRead(curve, angle, vars).text
}

/** The source a curve is drawn from, with the map from its positions back to the source as the user typed it. */
export function effectiveRead(
  curve: { readonly src: string; readonly fixed?: boolean },
  angle: Angle,
  vars: Vars = {},
): TypedText {
  if (curve.fixed) return { text: curve.src, inputPos: (pos) => pos }
  const operators = readOperators(curve.src)
  const prefixed = readPrefixes(operators)
  const read = translate(prefixed.text, angle, ownedNames(operators, vars))
  return { text: read.text, inputPos: (pos) => prefixed.inputPos(read.inputPos(pos)) }
}

/** A plan error as the user typed the curve: its names as typed, and its char position in the typed text. */
export function readError(e: unknown, read: TypedText): string {
  const message = (e as Error).message
  const char = (e as { char?: number }).char
  if (typeof char !== 'number') return radianText(message)
  const typed = read.inputPos(char - 1) + 1
  return radianText(message.replace(/\(char \d+\)$/, `(char ${typed})`))
}

/** Turn an expression (or a bare function name like `f`) into something callable. */
export function plan(src: string, vars: Vars): Curve {
  if (!maskComments(src).trim()) throw new Error('Nothing to calculate')
  if (hasEquation(src)) throw new Error('Plot an expression like x^2, not an equation')
  let node = parseAt(src)
  let variable = 'x'
  let params: readonly string[] = []
  // a saved curve is written as (x) so that x reads as a value, so brackets here are not stripped
  if (isSymbolNode(node)) {
    const f = funcOf(vars, node.name)
    if (f) {
      node = parseAt(`${f.name}(${f.params.join(', ')})`)
      variable = f.params[0] ?? 'x'
      params = f.params
    }
  }
  // a stored x (x = 2+4) must not turn the plot into a constant
  const scope = Object.fromEntries(Object.entries(vars).filter(([k]) => k !== 'x'))
  const expanded = expand(node, scope)
  // a parameter of the plotted function is its own name, even where a function has that name
  const values = Object.fromEntries(Object.entries(scope).filter(([k]) => !params.includes(k)))
  checkValues([node, expanded], values)
  return curveOf(modelOf(expanded, unknowns(expanded), variable))
}

/**
 * Sample `at` over [x0, x1] as polylines, cut wherever it is undefined or `breaks(previous, y)` says the
 * curve breaks between two samples.
 */
function sampleLines(
  at: Sampler,
  [x0, x1]: readonly [number, number],
  n: number,
  breaks: (previous: number, y: number) => boolean,
): Point[][] {
  const lines: Point[][] = []
  let line: Point[] = []
  let prev = Number.NaN
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n
    const y = at(x)
    if (!Number.isFinite(y) || breaks(prev, y)) {
      if (line.length > 1) lines.push(line)
      line = []
    }
    if (Number.isFinite(y)) line.push([x, y])
    prev = y
  }
  if (line.length > 1) lines.push(line)
  return lines
}

/**
 * Sample `at` over [x0, x1] and split into polylines wherever it is undefined
 * or jumps by more than `span` (the visible height), so 1/x and tan(x) don't draw an asymptote.
 */
export function trace(at: (x: number) => number, x0: number, x1: number, n: number, span: number) {
  return sampleLines(at, [x0, x1], n, (prev, y) => Math.abs(y - prev) > span)
}

/** The x range a shade is drawn over, with the most a curve may jump across and the samples taken across it. */
export interface ShadeView {
  x0: number
  x1: number
  span: number
  samples: number
}

/**
 * The polygons between a curve and the x axis over the bounds, each closed on the axis. The bounds are
 * clipped to the view. A shade splits where the curve is undefined, or where it jumps across the axis
 * (a pole); a steep rise that stays on one side of the axis is still shaded to its end.
 */
export function shadedPolygons(
  at: Sampler,
  [from, to]: readonly [number, number],
  view: ShadeView,
): Point[][] {
  const [low, high] = [Math.max(Math.min(from, to), view.x0), Math.min(Math.max(from, to), view.x1)]
  if (!(low < high)) return []
  const crossesAxis = (prev: number, y: number) =>
    Math.abs(y - prev) > view.span && Math.sign(y) !== Math.sign(prev)
  return sampleLines(at, [low, high], view.samples, crossesAxis).map((line) => [
    [line[0][0], 0],
    ...line,
    [line[line.length - 1][0], 0],
  ])
}

/** 1, 2 or 5 times a power of ten, at least `min`: grid spacing. */
export function niceStep(min: number) {
  const p = 10 ** Math.floor(Math.log10(min))
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= min)!
}

/** The y at an x, NaN or infinite where the curve is not drawn. */
export type Sampler = (x: number) => number

/** Relative step for a slope: small enough to be a tangent, large enough to avoid rounding noise. */
const SLOPE_STEP = 1e-6

/** The slopes either side of a point at one step, and the largest sample they were taken from. */
interface SideSlopes {
  back: number
  forward: number
  peak: number
}

/** The slopes just before and just after x, from steps of `h`; undefined where the curve is not drawn. */
function sideSlopes(at: Sampler, x: number, h: number): SideSlopes | undefined {
  const samples = [at(x - h), at(x), at(x + h)]
  if (!samples.every(Number.isFinite)) return undefined
  const [before, here, after] = samples
  return {
    back: (here - before) / h,
    forward: (after - here) / h,
    peak: Math.max(...samples.map(Math.abs)),
  }
}

const meanSlope = (sides: SideSlopes) => (sides.back + sides.forward) / 2

/**
 * dy/dx at x, the mean of the slopes either side; undefined where the curve is not drawn on one side,
 * at a corner (a gap between the sides that does not shrink as the step does, abs at 0), or at a jump
 * or pole (the slope grows as the step shrinks, or flips sign, as sign at 0 and 1/x just past its pole).
 */
export function slopeAt(at: Sampler, x: number): number | undefined {
  const h = SLOPE_STEP * (1 + Math.abs(x))
  const coarse = sideSlopes(at, x, h)
  const fine = sideSlopes(at, x, h / 10)
  if (!coarse || !fine) return undefined
  // a rounding error in a slope, magnified by the fine step's division
  const noise = (4 * Number.EPSILON * Math.max(coarse.peak, fine.peak)) / (h / 10)
  const gap = Math.abs(coarse.back - coarse.forward)
  const fineGap = Math.abs(fine.back - fine.forward)
  if (gap > noise && fineGap > gap / 2) return undefined
  const [coarseMean, fineMean] = [meanSlope(coarse), meanSlope(fine)]
  const steeper = Math.abs(fineMean) > 2 * Math.abs(coarseMean) + noise
  const reversed =
    Math.sign(fineMean) !== Math.sign(coarseMean) && Math.abs(fineMean - coarseMean) > noise
  if (steeper || reversed) return undefined
  return coarseMean
}

/**
 * The part of the tangent through `anchor` that lies inside `box`, as two screen-pixel ends, so the
 * line drawn is never longer than the plot. Screen y points down, so a positive slope rises to the right.
 * Undefined when the slope is undefined or not finite, or when the tangent misses the plot.
 */
export function tangentEnds(
  anchor: Point,
  slope: number | undefined,
  box: Box,
): [Point, Point] | undefined {
  if (slope === undefined || !Number.isFinite(slope)) return undefined
  const length = Math.hypot(1, slope)
  const direction: Point = [1 / length, -slope / length]
  const [xs, ys] = [
    axisSpan(anchor[0], direction[0], box.width),
    axisSpan(anchor[1], direction[1], box.height),
  ]
  const [from, to] = [Math.max(xs[0], ys[0]), Math.min(xs[1], ys[1])]
  if (from >= to) return undefined
  const at = (t: number): Point => [anchor[0] + t * direction[0], anchor[1] + t * direction[1]]
  return [at(from), at(to)]
}

/** The steps t along a line that keep `from + t * step` within [0, size]; nothing when the line is off it. */
function axisSpan(from: number, step: number, size: number): [number, number] {
  if (step === 0) return from >= 0 && from <= size ? [-Infinity, Infinity] : [Infinity, -Infinity]
  const [enter, leave] = [-from / step, (size - from) / step]
  return [Math.min(enter, leave), Math.max(enter, leave)]
}

/**
 * The dash offset that keeps the dashes of a tangent fixed on its anchor, as the clipped ends move with the
 * plot: the anchor's distance along the line from its start, negated.
 */
export function tangentDashOffset(anchor: Point, [start, end]: [Point, Point]): number {
  const [dx, dy] = [end[0] - start[0], end[1] - start[1]]
  const along = ((anchor[0] - start[0]) * dx + (anchor[1] - start[1]) * dy) / Math.hypot(dx, dy)
  return -along
}

/** A view's centre and scale: the centre of the plot in world units, and pixels per unit. */
export interface View {
  cx: number
  cy: number
  s: number
}

/** The largest scale at which values spread over `pixels` still fit with `margin` pixels to spare at each end. */
function scaleFitting(values: readonly number[], pixels: number, margin: number): number {
  const spread = Math.max(...values) - Math.min(...values)
  const room = pixels - 2 * margin
  return spread > 0 && room > 0 ? room / spread : Number.POSITIVE_INFINITY
}

/** The zoom limits of a plot: the scale never leaves this range. */
export const MIN_SCALE = 1e-6
export const MAX_SCALE = 1e6

/** The x axis is kept in view with the points only while that zooms out no more than this many times. */
const AXIS_ZOOM_OUT_LIMIT = 4

/** The centre that brings the values into view at `scale` with the least pan: the low end first, then the high. */
function centreShowing(
  values: readonly number[],
  centre: number,
  pixels: number,
  scale: number,
  margin: number,
): number {
  const [low, high] = [Math.min(...values), Math.max(...values)]
  const shownLow = revealedCentre(low, { centre, extent: pixels, scale }, margin)
  return revealedCentre(high, { centre: shownLow, extent: pixels, scale }, margin)
}

/** The view that shows the points at the largest scale they fit, with the least zoom out and pan; undefined when that scale is past the zoom limit. */
function viewShowing(view: View, points: readonly Point[], frame: Box & { margin: number }) {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const s = Math.min(
    view.s,
    scaleFitting(xs, frame.width, frame.margin),
    scaleFitting(ys, frame.height, frame.margin),
  )
  if (s < MIN_SCALE) return undefined
  const cx = centreShowing(xs, view.cx, frame.width, s, frame.margin)
  const cy = centreShowing(ys, view.cy, frame.height, s, frame.margin)
  return { cx, cy, s }
}

/**
 * The view that brings every point inside a plot of `frame` with `margin` pixels to spare. It zooms out only
 * as far as the points need and pans only as far as they need; a view that already shows them is returned as it is.
 * The x axis is brought in too when that costs at most AXIS_ZOOM_OUT_LIMIT times zoom out. A view that would
 * need a scale past the zoom limits is not moved at all.
 */
export function viewIncluding(
  view: View,
  points: readonly Point[],
  frame: Box & { margin: number },
): View {
  if (!points.length) return view
  const needed = viewShowing(view, points, frame)
  if (!needed || (needed.cx === view.cx && needed.cy === view.cy && needed.s === view.s))
    return view
  const withAxis = viewShowing(view, [...points, ...points.map(([x]): Point => [x, 0])], frame)
  return withAxis && withAxis.s >= needed.s / AXIS_ZOOM_OUT_LIMIT ? withAxis : needed
}

/** Samples across `reach` either side of a tap; the drawn polyline is split where `trace` splits it. */
const REACH_SAMPLES = 64

/** The distance from `point` to the segment `a`–`b`, and the x of the nearest point on it. */
function nearestOnSegment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point) {
  const [dx, dy] = [bx - ax, by - ay]
  const lengthSquared = dx * dx + dy * dy
  const along = lengthSquared === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lengthSquared
  const t = Math.min(1, Math.max(0, along))
  const [x, y] = [ax + t * dx, ay + t * dy]
  return { x, distance: Math.hypot(x - px, y - py) }
}

/** The nearest point of the drawn curve to `point` within `reach`, measured to its segments. */
function closestOnCurve(point: Point, at: Sampler, view: NearView) {
  let closest = { x: point[0], distance: Number.POSITIVE_INFINITY }
  const [x0, x1] = [point[0] - view.reach, point[0] + view.reach]
  for (const line of trace(at, x0, x1, REACH_SAMPLES, view.span)) {
    for (let i = 1; i < line.length; i++) {
      const hit = nearestOnSegment(point, line[i - 1], line[i])
      if (hit.distance < closest.distance) closest = hit
    }
  }
  return closest
}

/** How far a tap reaches, and how tall the visible view is (a jump taller than this breaks a curve). */
export interface NearView {
  reach: number
  span: number
}

/**
 * The curve drawn closest to `point` within `view.reach` (in the same units), its index, the x of the
 * nearest point on it and how far that point is; the first curve wins a tie.
 */
export function nearestCurve(
  point: Point,
  samplers: readonly (Sampler | undefined)[],
  view: NearView,
): { index: number; x: number; distance: number } | undefined {
  let best: { index: number; x: number; distance: number } | undefined
  samplers.forEach((at, index) => {
    if (!at) return
    const hit = closestOnCurve(point, at, view)
    if (hit.distance < (best?.distance ?? view.reach)) best = { index, ...hit }
  })
  return best
}

export interface Reading {
  name: string
  x: number
  y: number | undefined
  slope: number | undefined
}

/** A value this small, in pixels of the view, is rounding noise and reads as zero. */
const NOISE_PIXELS = 1e-3
const SIGNIFICANT = 3
/** toFixed takes at most 100; far beyond the zoom no more than this many decimals is ever shown. */
const MAX_DECIMALS = 20

/** The decimals one screen pixel of the view calls for. */
const zoomDecimals = (unitsPerPixel: number) =>
  Math.max(0, Math.ceil(-Math.log10(unitsPerPixel)) + 1)

/** The decimals that keep a value to SIGNIFICANT digits. */
function significantDecimals(value: number): number {
  if (value === 0) return 0
  return Math.max(0, SIGNIFICANT - 1 - Math.floor(Math.log10(Math.abs(value))))
}

const fixed = (value: number, decimals: number) =>
  String(Number(value.toFixed(Math.min(MAX_DECIMALS, decimals))))

/** A y as text: to significant digits, or 0 when it is rounding noise at this zoom. */
function shownValue(value: number, unitsPerPixel: number): string {
  if (Math.abs(value) < unitsPerPixel * NOISE_PIXELS) return '0'
  return fixed(value, Math.max(zoomDecimals(unitsPerPixel), significantDecimals(value)))
}

/** A slope as text: to the zoom's decimals or significant digits, never zeroed, since a gentle slope is still a slope. */
const shownSlope = (value: number, unitsPerPixel: number) =>
  fixed(value, Math.max(zoomDecimals(unitsPerPixel), significantDecimals(value)))

/** The texts of a reading: x to the zoom's decimals; y as shownValue; slope as shownSlope, undefined where there is none. */
export function traceFields(reading: Reading, unitsPerPixel: number) {
  return {
    x: fixed(reading.x, zoomDecimals(unitsPerPixel)),
    y: reading.y === undefined ? 'undefined' : shownValue(reading.y, unitsPerPixel),
    slope: reading.slope === undefined ? undefined : shownSlope(reading.slope, unitsPerPixel),
  }
}

/** One reading as text, for a screen reader: name, then x, y and slope from traceFields. */
export function traceReadout(reading: Reading, unitsPerPixel: number): string {
  const shown = traceFields(reading, unitsPerPixel)
  const slope = shown.slope === undefined ? '' : `, slope = ${shown.slope}`
  return `${reading.name}: x = ${shown.x}, y = ${shown.y}${slope}`
}

/** The x granularity the user can pick; Auto follows the zoom. */
export const STEP_CHOICES = ['auto', 1, 0.5, 0.1, 0.01] as const
export type StepChoice = (typeof STEP_CHOICES)[number]

export const isStepChoice = (value: unknown): value is StepChoice =>
  STEP_CHOICES.some((choice) => choice === value)

/** Decimals that write every multiple of `step` exactly, so 3 steps of 0.1 read as 0.3. */
const decimalsOf = (step: number) => Math.max(0, Math.ceil(-Math.log10(step)))

/** The multiple of `step` with this index, without the float noise of the multiplication. */
const gridValue = (index: number, step: number) => Number((index * step).toFixed(decimalsOf(step)))

/** The x spacing: the chosen step, or for Auto a nice step at least `pixels` wide at this zoom. */
export function gridStep(choice: StepChoice, pixels: number, unitsPerPixel: number): number {
  return choice === 'auto' ? niceStep(pixels * unitsPerPixel) : choice
}

/** Most grid lines drawn on one axis; a view with more is only float noise past its range. */
const MAX_GRID_LINES = 200

/** The multiples of `step` from `from` to `to`, counted by index, so a value too big to take a step still ends. */
export function gridLines(from: number, to: number, step: number): number[] {
  const first = Math.ceil(from / step)
  const count = Math.min(Math.floor(to / step) - first + 1, MAX_GRID_LINES)
  return Array.from({ length: Math.max(0, count) }, (_, i) => (first + i) * step)
}

/** The multiple of `step` nearest x. */
export function snapToStep(x: number, step: number): number {
  return gridValue(Math.round(x / step), step)
}

/** How many steps either side of the nearest multiple a tap on a fixed step looks for a drawn point. */
const GRID_SEARCH = 2

/**
 * The multiple of `step` nearest x where `at` is drawn, looking GRID_SEARCH steps either side; undefined
 * when none nearby is drawn. Keeps a tap on 1/x, where x = 0 is not drawn, on the grid.
 */
export function gridPointOn(x: number, step: number, at: Sampler): number | undefined {
  const nearest = snapToStep(x, step)
  const offsets = Array.from({ length: 2 * GRID_SEARCH + 1 }, (_, i) => i - GRID_SEARCH)
  const multiples = offsets
    .map((k) => snapToStep(nearest + k * step, step))
    .sort((a, b) => Math.abs(a - x) - Math.abs(b - x))
  return multiples.find((m) => Number.isFinite(at(m)))
}

/** The multiple of `step` one step beyond x in `direction`; a point already on the grid moves by one step. */
export function stepBeyond(x: number, step: number, direction: 1 | -1): number {
  const ratio = x / step
  const nearest = Math.round(ratio)
  if (gridValue(nearest, step) === x) return gridValue(nearest + direction, step)
  return gridValue(direction > 0 ? Math.ceil(ratio) : Math.floor(ratio), step)
}

const COORDINATE = /^[-+]?(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?$/i

/** A number typed into a coordinate field, with a comma or a point as the decimal mark; undefined when it is empty, not a plain decimal, or not finite. */
export function parseCoordinate(text: string): number | undefined {
  const trimmed = text.trim().replace(',', '.')
  if (!COORDINATE.test(trimmed)) return undefined
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : undefined
}

export interface Box {
  width: number
  height: number
}

/** The gap between a point and its label, clear of the dot's radius. */
const LABEL_GAP = 10
/** Half the dot's size, with a pixel to spare: the footprint a label should not cover. */
const DOT_HALF = 6

export interface Rect extends Box {
  x: number
  y: number
}

/**
 * The plot a label goes in, and the controls laid over it that the label should not cover. `kept` is
 * the offset from the point of the spot the label had, tried first so that it keeps its side.
 */
export interface LabelArea extends Box {
  obstacles: readonly Rect[]
  kept?: Point
}

/**
 * The centre of a view that brings `value` inside it, with `margin` pixels to spare at each edge; the
 * view does not move when the value is already shown, and an empty view stays where it is.
 */
export function revealedCentre(
  value: number,
  view: { centre: number; extent: number; scale: number },
  margin: number,
): number {
  if (!view.extent) return view.centre
  const half = view.extent / 2 / view.scale
  const pad = margin / view.scale
  if (value < view.centre - half + pad) return value + half - pad
  if (value > view.centre + half - pad) return value - half + pad
  return view.centre
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

const overlapArea = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))

const insideArea = (rect: Rect, area: Box) =>
  rect.x >= 0 &&
  rect.y >= 0 &&
  rect.x + rect.width <= area.width &&
  rect.y + rect.height <= area.height

/** The four corners beside a point, in order of preference: right and below, then flipped on each axis. */
function cornerSpots(point: Point, label: Box): Point[] {
  const [right, left] = [point[0] + LABEL_GAP, point[0] - LABEL_GAP - label.width]
  const [below, above] = [point[1] + LABEL_GAP, point[1] - LABEL_GAP - label.height]
  return [
    [right, below],
    [left, below],
    [right, above],
    [left, above],
  ]
}

/** Spots that line the label up with the point or with a control's edges, once the corners are taken. */
function edgeSpots(point: Point, label: Box, obstacles: readonly Rect[]): Point[] {
  const xs = [point[0] + LABEL_GAP, point[0] - LABEL_GAP - label.width]
  const ys = [point[1] + LABEL_GAP, point[1] - LABEL_GAP - label.height]
  for (const o of obstacles) {
    xs.push(
      o.x - LABEL_GAP - label.width,
      o.x + o.width + LABEL_GAP,
      o.x,
      o.x + o.width - label.width,
    )
    ys.push(
      o.y - LABEL_GAP - label.height,
      o.y + o.height + LABEL_GAP,
      o.y,
      o.y + o.height - label.height,
    )
  }
  return xs.flatMap((x) => ys.map((y): Point => [x, y]))
}

/** Nearer spots first, so a label that has to move stays close to its point. */
function byDistanceTo(point: Point, label: Box) {
  const distance = ([x, y]: Point) =>
    Math.hypot(x + label.width / 2 - point[0], y + label.height / 2 - point[1])
  return (a: Point, b: Point) => distance(a) - distance(b)
}

interface Spot {
  shown: Rect
  fits: boolean
  coversDot: boolean
  overlap: number
}

/** Negative when `a` is the better spot: off the dot, then with less of a control covered, then inside the plot. */
const compareSpots = (a: Spot, b: Spot) =>
  Number(a.coversDot) - Number(b.coversDot) ||
  a.overlap - b.overlap ||
  Number(!a.fits) - Number(!b.fits)

/**
 * The top-left corner of a label beside a point. Corners come first, so today's placement stays when
 * it is free; then the spots along the controls' edges, nearest first. A spot over the dot loses, then
 * the spot covering least of a control wins, and a spot pushed inside the plot loses a tie to one that fits.
 */
export function placeLabel(point: Point, label: Box, area: LabelArea): Point {
  const [px, py] = [clamp(point[0], 0, area.width), clamp(point[1], 0, area.height)]
  const dot: Rect = {
    x: px - DOT_HALF,
    y: py - DOT_HALF,
    width: 2 * DOT_HALF,
    height: 2 * DOT_HALF,
  }
  const kept = area.kept ? [[px + area.kept[0], py + area.kept[1]] as Point] : []
  const spots = [
    ...kept,
    ...cornerSpots([px, py], label),
    ...edgeSpots([px, py], label, area.obstacles).sort(byDistanceTo([px, py], label)),
  ]
  const scored = spots.map(([x, y]): Spot => {
    const rect: Rect = { x, y, width: label.width, height: label.height }
    const shown: Rect = {
      ...rect,
      x: clamp(x, 0, area.width - label.width),
      y: clamp(y, 0, area.height - label.height),
    }
    return {
      shown,
      fits: insideArea(rect, area),
      coversDot: overlapArea(shown, dot) > 0,
      overlap: area.obstacles.reduce((sum, o) => sum + overlapArea(shown, o), 0),
    }
  })
  const best = scored.reduce((a, b) => (compareSpots(b, a) < 0 ? b : a), scored[0])
  return [best.shown.x, best.shown.y]
}
