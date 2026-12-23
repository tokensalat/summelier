import { isSymbolNode, parse, Unit, type MathNode } from 'mathjs'
import { expand, funcOf, unknowns, type Vars } from './engine.ts'

export type Point = [number, number]

export interface Curve {
  /** the independent variable: x, or the single free name if there is no x */
  x: string
  /** other free names; each becomes a slider */
  free: string[]
  at(x: number, params: Record<string, number>): number
}

/** One-letter names that are constants, not units. */
const CONSTANT_LETTERS = new Set(['e', 'i'])

/** math.js reads b, m or s as a unit; in a plot such a name is a parameter with a slider. */
const isUnitParameter = (name: string) =>
  name.length === 1 && !CONSTANT_LETTERS.has(name) && Unit.isValuelessUnit(name)

/** Free names of a plot: unknowns() drops one-letter units, which are added back here. */
function plotNames(node: MathNode): string[] {
  const units: string[] = []
  node.traverse((n, path) => {
    if (isSymbolNode(n) && path !== 'fn' && isUnitParameter(n.name)) units.push(n.name)
  })
  return [...new Set([...unknowns(node), ...units])]
}

/** Turn an expression (or a bare function name like `f`) into something callable. */
export function plan(src: string, vars: Vars): Curve {
  if (src.includes('=')) throw new Error('Plot an expression like x^2, not an equation')
  let node = parse(src)
  if (isSymbolNode(node)) {
    const f = funcOf(vars, node.name)
    if (f) node = parse(`${f.name}(${f.params.join(', ')})`)
  }
  // a stored x (x = 2+4) must not turn the plot into a constant
  node = expand(node, Object.fromEntries(Object.entries(vars).filter(([k]) => k !== 'x')))
  const names = plotNames(node)
  const x = names.includes('x') ? 'x' : (names[0] ?? 'x')
  const code = node.compile()
  return {
    x,
    free: names.filter((n) => n !== x),
    at(v, params) {
      try {
        const y: unknown = code.evaluate({ ...params, [x]: v })
        return typeof y === 'number' ? y : Number.NaN // complex results are simply not drawn
      } catch {
        return Number.NaN
      }
    },
  }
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
