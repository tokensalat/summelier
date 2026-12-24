import { isComplex, isFunctionNode, isSymbolNode, parse, Unit, type MathNode } from 'mathjs'
import { expand, funcOf, unknowns, type Vars } from './engine.ts'

export type Point = [number, number]

export interface Curve {
  /** the independent variable: x, or the first free name if there is no x */
  x: string
  /** other free names; each becomes a slider */
  free: string[]
  at(x: number, params: Record<string, number>): number
}

/** x values at which a plot is tried, with every slider at 1, to see what kind of value it gives. */
const SAMPLES = [-2.5, -0.5, 0.5, 2.5]

/** A one-letter unit such as b (bit) or m (metre); e and i are not units. */
const isUnitLetter = (name: string) => name.length === 1 && Unit.isValuelessUnit(name)

/** The written input and the bodies of the stored functions it calls: what the user typed. */
function writtenTrees(node: MathNode, vars: Vars, seen: Set<string> = new Set()): MathNode[] {
  const bodies: MathNode[] = []
  node.traverse((n) => {
    if (!isFunctionNode(n) || seen.has(n.fn.name)) return
    const f = funcOf(vars, n.fn.name)
    if (!f) return
    seen.add(n.fn.name)
    bodies.push(...writtenTrees(f.expr, vars, seen))
  })
  return [node, ...bodies]
}

/** One-letter unit names typed in the input or a called function; a stored variable of the name wins. */
function typedUnitLetters(node: MathNode, vars: Vars): Set<string> {
  const names = new Set<string>()
  for (const tree of writtenTrees(node, vars))
    tree.traverse((n, path) => {
      if (isSymbolNode(n) && path !== 'fn' && isUnitLetter(n.name) && !Object.hasOwn(vars, n.name))
        names.add(n.name)
    })
  return names
}

/** The names among `wanted` that appear in `node`, in source order. */
function namesInOrder(node: MathNode, wanted: ReadonlySet<string>): string[] {
  const names: string[] = []
  node.traverse((n, path) => {
    if (isSymbolNode(n) && path !== 'fn' && wanted.has(n.name) && !names.includes(n.name))
      names.push(n.name)
  })
  return names
}

/** A compiled plot: its variable, its sliders, and the code that evaluates it. */
interface Model {
  x: string
  free: string[]
  code: ReturnType<MathNode['compile']>
}

/** `variable` is the x when it is among `names`; otherwise the first name, or `variable` if there is none. */
function modelOf(node: MathNode, names: string[], variable: string): Model {
  const x = names.includes(variable) ? variable : (names[0] ?? variable)
  return { x, free: names.filter((n) => n !== x), code: node.compile() }
}

/** The value at `scope`; undefined when math.js throws on it. */
function valueOf(model: Model, scope: Record<string, number>): unknown {
  try {
    return model.code.evaluate(scope)
  } catch {
    return undefined
  }
}

/** A unit reading is kept when some sample is a number (NaN included) or complex; a Unit or a throw is not. */
function readsAsNumbers(model: Model): boolean {
  const sliders = Object.fromEntries(model.free.map((name) => [name, 1]))
  return SAMPLES.some((v) => {
    const y = valueOf(model, { ...sliders, [model.x]: v })
    return typeof y === 'number' || isComplex(y)
  })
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

/** Turn an expression (or a bare function name like `f`) into something callable. */
export function plan(src: string, vars: Vars): Curve {
  if (src.includes('=')) throw new Error('Plot an expression like x^2, not an equation')
  let node = parse(src)
  let variable = 'x'
  if (isSymbolNode(node)) {
    const f = funcOf(vars, node.name)
    if (f) {
      node = parse(`${f.name}(${f.params.join(', ')})`)
      variable = f.params[0] ?? 'x'
    }
  }
  // a stored x (x = 2+4) must not turn the plot into a constant
  const expanded = expand(node, Object.fromEntries(Object.entries(vars).filter(([k]) => k !== 'x')))
  const names = unknowns(expanded)
  const master = modelOf(expanded, names, variable)
  if (readsAsNumbers(master)) return curveOf(master)
  // no sample reads as a number: a unit letter the user typed was read as a unit, so it is a slider
  const wanted = new Set([...names, ...typedUnitLetters(node, vars)])
  return curveOf(modelOf(expanded, namesInOrder(expanded, wanted), variable))
}

/**
 * Sample `at` over [x0, x1] and split into polylines wherever it is undefined
 * or jumps by more than `span` (the visible height), so 1/x and tan(x) don't draw an asymptote.
 */
export function trace(at: (x: number) => number, x0: number, x1: number, n: number, span: number) {
  const lines: Point[][] = []
  let line: Point[] = []
  let prev = Number.NaN
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n
    const y = at(x)
    if (!Number.isFinite(y) || Math.abs(y - prev) > span) {
      if (line.length > 1) lines.push(line)
      line = []
    }
    if (Number.isFinite(y)) line.push([x, y])
    prev = y
  }
  if (line.length > 1) lines.push(line)
  return lines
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
/** How far apart the slopes on either side of a point may be, relative to their size, and still be one slope. */
const SLOPE_AGREEMENT = 1e-3
/** Slopes smaller than this are compared against it, so a turning point (slope 0) is not a corner. */
const SLOPE_FLOOR = 1e-2

/**
 * dy/dx at x, from the points either side; undefined where the curve is not drawn on one side,
 * or where the two sides disagree (a corner such as abs at 0).
 */
export function slopeAt(at: Sampler, x: number): number | undefined {
  const h = SLOPE_STEP * (1 + Math.abs(x))
  const [before, here, after] = [at(x - h), at(x), at(x + h)]
  if (![before, here, after].every(Number.isFinite)) return undefined
  const back = (here - before) / h
  const forward = (after - here) / h
  const scale = Math.max(Math.abs(back), Math.abs(forward), SLOPE_FLOOR)
  if (Math.abs(back - forward) > SLOPE_AGREEMENT * scale) return undefined
  return (back + forward) / 2
}

/** Samples across `reach` either side of the point's x. */
const REACH_SAMPLES = 64

/** The sample of the curve nearest `[px, py]`: its x and distance; infinite when nothing is drawn in reach. */
function closestSample([px, py]: Point, at: Sampler, reach: number) {
  let closest = { x: px, distance: Number.POSITIVE_INFINITY }
  for (let k = 0; k <= REACH_SAMPLES; k++) {
    const x = px - reach + (2 * reach * k) / REACH_SAMPLES
    const y = at(x)
    const distance = Math.hypot(x - px, y - py)
    if (Number.isFinite(y) && distance < closest.distance) closest = { x, distance }
  }
  return closest
}

/**
 * The curve drawn closest to `point` within `reach` (in the same units), its index and the x of the
 * nearest point on it; the first curve wins a tie.
 */
export function nearestCurve(
  point: Point,
  samplers: readonly (Sampler | undefined)[],
  reach: number,
): { index: number; x: number } | undefined {
  let best: { index: number; x: number; distance: number } | undefined
  samplers.forEach((at, index) => {
    if (!at) return
    const hit = closestSample(point, at, reach)
    if (hit.distance < (best?.distance ?? reach)) best = { index, ...hit }
  })
  return best && { index: best.index, x: best.x }
}

export interface Reading {
  name: string
  x: number
  y: number | undefined
  slope: number | undefined
}

/** Decimals to show a value to `SIGNIFICANT` digits, but never fewer than the zoom shows. */
const SIGNIFICANT = 3
function decimalsFor(value: number, unitsPerPixel: number): number {
  const byZoom = Math.max(0, Math.ceil(-Math.log10(unitsPerPixel)) + 1)
  if (value === 0) return byZoom
  const bySignificance = Math.max(0, SIGNIFICANT - 1 - Math.floor(Math.log10(Math.abs(value))))
  return Math.max(byZoom, bySignificance)
}

/** One reading as text; `unitsPerPixel` sets the decimals, so a zoomed-in view shows more of them. */
export function traceReadout(reading: Reading, unitsPerPixel: number): string {
  const shown = (value: number) => String(Number(value.toFixed(decimalsFor(value, unitsPerPixel))))
  const y = reading.y === undefined ? 'undefined' : shown(reading.y)
  const slope = reading.slope === undefined ? '' : `, slope = ${shown(reading.slope)}`
  return `${reading.name}: x = ${shown(reading.x)}, y = ${y}${slope}`
}
