import {
  isConstantNode,
  isFunctionNode,
  isOperatorNode,
  isSymbolNode,
  parse,
  Unit,
  type MathNode,
} from 'mathjs'
import { expand, funcOf, isConstant, type Vars } from './engine.ts'

export type Point = [number, number]

export interface Curve {
  /** the independent variable: x, or the first free name if there is no x */
  x: string
  /** other free names; each becomes a slider */
  free: string[]
  at(x: number, params: Record<string, number>): number
}

/** Constants that are also one-letter unit names. */
const CONSTANT_LETTERS = new Set(['e', 'i'])

/** A one-letter unit such as b (bit) or m (metre): a parameter in a plot that uses no units. */
const isParameterUnit = (name: string) =>
  name.length === 1 && !CONSTANT_LETTERS.has(name) && Unit.isValuelessUnit(name)

const isUnitSymbol = (node: MathNode) => isSymbolNode(node) && Unit.isValuelessUnit(node.name)

/** `2b` and `3t` are a number times a parameter; `x m` and `m x` multiply in a unit. */
const isUnitProduct = (node: MathNode) =>
  isOperatorNode(node) &&
  node.implicit === true &&
  !(isConstantNode(node.args[0]) && typeof node.args[0].value === 'number')

/** The written input and the bodies of the stored functions it calls, so their names count too. */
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

/**
 * True when the written text works in units: a multi-letter unit, a conversion, a number or unit call,
 * or a unit letter multiplied in by juxtaposition (`x m`). Stored values are not looked at.
 */
function usesUnits(node: MathNode): boolean {
  let found = false
  node.traverse((n, path) => {
    if (isSymbolNode(n) && path !== 'fn' && n.name.length > 1 && Unit.isValuelessUnit(n.name))
      found = true
    if (isOperatorNode(n) && (n.fn === 'to' || (isUnitProduct(n) && n.args.some(isUnitSymbol))))
      found = true
    if (
      isFunctionNode(n) &&
      (n.fn.name === 'unit' || (n.fn.name === 'number' && n.args.length === 2))
    )
      found = true
  })
  return found
}

/** One-letter unit names the written text uses as parameters; a stored value of the same name wins. */
function unitParameters(trees: MathNode[], vars: Vars): Set<string> {
  const names = new Set<string>()
  for (const tree of trees)
    tree.traverse((n, path) => {
      if (
        isSymbolNode(n) &&
        path !== 'fn' &&
        isParameterUnit(n.name) &&
        !Object.hasOwn(vars, n.name)
      )
        names.add(n.name)
    })
  return names
}

/** Names in source order: non-constants, and the unit parameters. */
function plotNames(node: MathNode, parameters: ReadonlySet<string>): string[] {
  const names: string[] = []
  node.traverse((n, path) => {
    if (!isSymbolNode(n) || path === 'fn' || names.includes(n.name)) return
    if (parameters.has(n.name) || !isConstant(n.name)) names.push(n.name)
  })
  return names
}

/** Turn an expression (or a bare function name like `f`) into something callable. */
export function plan(src: string, vars: Vars): Curve {
  if (src.includes('=')) throw new Error('Plot an expression like x^2, not an equation')
  let node = parse(src)
  if (isSymbolNode(node)) {
    const f = funcOf(vars, node.name)
    if (f) node = parse(`${f.name}(${f.params.join(', ')})`)
  }
  const trees = writtenTrees(node, vars)
  const parameters = trees.some(usesUnits) ? new Set<string>() : unitParameters(trees, vars)
  // a stored x (x = 2+4) must not turn the plot into a constant
  const expanded = expand(node, Object.fromEntries(Object.entries(vars).filter(([k]) => k !== 'x')))
  const names = plotNames(expanded, parameters)
  const x = names.includes('x') ? 'x' : (names[0] ?? 'x')
  const free = names.filter((n) => n !== x)
  const code = expanded.compile()
  return {
    x,
    free,
    at(v, params) {
      // only this curve's own sliders, so another curve's slider cannot replace a unit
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
