import { isFunctionNode, isSymbolNode, parse, Unit, type MathNode } from 'mathjs'
import { expand, funcOf, unknowns, type Vars } from './engine.ts'

export type Point = [number, number]

export interface Curve {
  /** the independent variable: x, or the first free name if there is no x */
  x: string
  /** other free names; each becomes a slider */
  free: string[]
  at(x: number, params: Record<string, number>): number
}

/** x values at which a curve is tried, with every slider at 1, to see whether it draws anything. */
const SAMPLES = [-100, -7.3, -2.1, -0.4, -0.01, -0.001, 0.001, 0.01, 0.7, 1.9, 4.6, 9.2, 100]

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

const sliders = (names: string[]) => Object.fromEntries(names.map((name) => [name, 1]))

/** A curve over `names`: `variable` is the x, or the first name if it is absent; the rest are sliders. */
function curveOf(node: MathNode, names: string[], variable: string): Curve {
  const x = names.includes(variable) ? variable : (names[0] ?? variable)
  const free = names.filter((n) => n !== x)
  const code = node.compile()
  return {
    x,
    free,
    at(v, params) {
      const own = Object.fromEntries(free.map((name) => [name, params[name]]))
      try {
        const y: unknown = code.evaluate({ ...own, [x]: v })
        return typeof y === 'number' ? y : Number.NaN // complex results are simply not drawn
      } catch {
        return Number.NaN
      }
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
  const curve = curveOf(expanded, names, variable)
  const drawsSomething = SAMPLES.some((v) => Number.isFinite(curve.at(v, sliders(curve.free))))
  if (drawsSomething) return curve
  // nothing drawn: a unit letter the user typed was read as a unit, so it is a slider instead
  const wanted = new Set([...names, ...typedUnitLetters(node, vars)])
  return curveOf(expanded, namesInOrder(expanded, wanted), variable)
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
