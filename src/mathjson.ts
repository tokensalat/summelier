import { ComputeEngine, type MathJsonExpression } from '@cortex-js/compute-engine'
import {
  ConstantNode,
  evaluate,
  FunctionNode as CallNode,
  isArrayNode,
  isConstantNode,
  isFunctionNode,
  isOperatorNode,
  isParenthesisNode,
  isSymbolNode,
  unitNameOf,
} from './math.ts'
import { radianNameOf } from './degrees.ts'
import { lowerExactCalls } from './exactCalls.ts'
import type { FunctionNode, OperatorNode, OperatorNodeFn, OperatorNodeOp, MathNode } from 'mathjs'

type AnyOperatorNode = OperatorNode<OperatorNodeOp, OperatorNodeFn>

/** A free name the symbolic engine already defines would silently mean that definition. */
export class ReservedNameError extends Error {}

/** Names a function's own parameters bind while its body is read: inside it they are never units. */
export type Bound = ReadonlySet<string>

export const NO_BOUND: Bound = new Set()

/** The unit a name refers to, unless `bound` makes it the parameter of the function being read. */
const unitOf = (name: string, bound: Bound): string | undefined =>
  bound.has(name) ? undefined : unitNameOf(name)

/** True for a name that refers to a unit, so `@m` and `cm` do, a bare `m` does not. */
export const isUnitName = (name: string, bound: Bound): boolean => unitOf(name, bound) !== undefined

const engine = new ComputeEngine()

const CONSTANT_NAMES: ReadonlyMap<string, string> = new Map([
  ['pi', 'Pi'],
  ['e', 'ExponentialE'],
  ['i', 'ImaginaryUnit'],
])

// Compute Engine cannot solve a secant, cosecant or cotangent, but solves the reciprocal of its cosine, sine or tangent
const RECIPROCAL_FUNCTIONS: ReadonlyMap<string, string> = new Map([
  ['sec', 'Cos'],
  ['csc', 'Sin'],
  ['cot', 'Tan'],
])

const FUNCTION_NAMES: ReadonlyMap<string, string> = new Map([
  ['sin', 'Sin'],
  ['ln', 'Ln'],
  ['cos', 'Cos'],
  ['tan', 'Tan'],
  ['asin', 'Arcsin'],
  ['acos', 'Arccos'],
  ['atan', 'Arctan'],
  ['arcsin', 'Arcsin'],
  ['arccos', 'Arccos'],
  ['arctan', 'Arctan'],
  ['sqrt', 'Sqrt'],
  ['exp', 'Exp'],
  ['abs', 'Abs'],
  ['min', 'Min'],
  ['max', 'Max'],
  ['floor', 'Floor'],
  ['ceil', 'Ceil'],
  ['sinh', 'Sinh'],
  ['cosh', 'Cosh'],
  ['tanh', 'Tanh'],
  ['asinh', 'Arsinh'],
])

// a degree function is its radian function with the degrees converted, since Compute Engine works in radians
const inRadians = (degrees: MathJsonExpression): MathJsonExpression => [
  'Multiply',
  degrees,
  ['Divide', 'Pi', 180],
]
const inDegrees = (radians: MathJsonExpression): MathJsonExpression => [
  'Multiply',
  ['Divide', 180, 'Pi'],
  radians,
]
const reciprocal = (x: MathJsonExpression): MathJsonExpression => ['Divide', 1, x]

const always = (): boolean => true
const inUnitRange = (x: number): boolean => Math.abs(x) <= 1
// a secant or cosecant is inverted from 1/x, which is in the unit range only outside the open interval (-1, 1)
const outsideUnit = (x: number): boolean => Math.abs(x) >= 1

// an inverse of a plain number is worked out here, so Compute Engine never writes it as a decimal over pi
const inverseDegrees = (
  x: MathJsonExpression,
  radiansOf: (value: number) => number,
  inDomain: (value: number) => boolean,
  otherwise: (value: MathJsonExpression) => MathJsonExpression,
): MathJsonExpression =>
  typeof x === 'number' && inDomain(x)
    ? Number(((radiansOf(x) * 180) / Math.PI).toPrecision(15))
    : otherwise(x)

interface DegreeFunction {
  /** The arguments it takes; with any other number it is read as its radian function, as the radian input is. */
  readonly arity: number
  readonly convert: (args: readonly MathJsonExpression[]) => MathJsonExpression
}

const unary = (convert: (x: MathJsonExpression) => MathJsonExpression): DegreeFunction => ({
  arity: 1,
  convert: ([x]) => convert(x),
})

const DEGREE_FUNCTIONS: ReadonlyMap<string, DegreeFunction> = new Map([
  ['sin_deg', unary((x) => ['Sin', inRadians(x)])],
  ['cos_deg', unary((x) => ['Cos', inRadians(x)])],
  ['tan_deg', unary((x) => ['Tan', inRadians(x)])],
  ['sec_deg', unary((x) => reciprocal(['Cos', inRadians(x)]))],
  ['csc_deg', unary((x) => reciprocal(['Sin', inRadians(x)]))],
  ['cot_deg', unary((x) => reciprocal(['Tan', inRadians(x)]))],
  [
    'asin_deg',
    unary((x) => inverseDegrees(x, Math.asin, inUnitRange, (a) => inDegrees(['Arcsin', a]))),
  ],
  [
    'acos_deg',
    unary((x) => inverseDegrees(x, Math.acos, inUnitRange, (a) => inDegrees(['Arccos', a]))),
  ],
  ['atan_deg', unary((x) => inverseDegrees(x, Math.atan, always, (a) => inDegrees(['Arctan', a])))],
  [
    'asec_deg',
    unary((x) =>
      inverseDegrees(
        x,
        (v) => Math.acos(1 / v),
        outsideUnit,
        (a) => inDegrees(['Arcsec', a]),
      ),
    ),
  ],
  [
    'acsc_deg',
    unary((x) =>
      inverseDegrees(
        x,
        (v) => Math.asin(1 / v),
        outsideUnit,
        (a) => inDegrees(['Arccsc', a]),
      ),
    ),
  ],
  [
    'acot_deg',
    unary((x) =>
      inverseDegrees(
        x,
        (v) => Math.atan(1 / v),
        always,
        (a) => inDegrees(['Arccot', a]),
      ),
    ),
  ],
  ['atan2_deg', { arity: 2, convert: ([y, x]) => inDegrees(['Arctan2', y, x]) }],
])

const UNIT_HEADS: ReadonlyMap<string, string> = new Map([
  ['multiply', 'Multiply'],
  ['divide', 'Divide'],
])

const OPERATOR_NAMES: ReadonlyMap<string, string> = new Map([
  ['add', 'Add'],
  ['subtract', 'Subtract'],
  ['multiply', 'Multiply'],
  ['divide', 'Divide'],
  ['pow', 'Power'],
  ['mod', 'Mod'],
])

/** Compute Engine's call for a math.js function it does not know, by argument count. */
function solverCall(name: string, args: MathNode[]): MathNode | undefined {
  const [a, b] = args
  const call = (fn: string, ...params: MathNode[]) => new CallNode(fn, params)
  const constant = (value: number) => new ConstantNode(value)
  switch (`${name}/${args.length}`) {
    case 'cbrt/1':
      return call('Root', a, constant(3))
    case 'nthRoot/1':
      return call('Sqrt', a)
    case 'nthRoot/2':
      return call('Root', a, b)
    case 'log2/1':
      return call('Log', a, constant(2))
    case 'expm1/1':
      return call('Subtract', call('Exp', a), constant(1))
    case 'cube/1':
      return call('Power', a, constant(3))
    case 'gamma/1':
      return call('Gamma', a)
    case 'erf/1':
      return call('Erf', a)
    case 'zeta/1':
      return call('Zeta', a)
    case 'atan2/2':
      return call('Arctan2', a, b)
    default:
      return undefined
  }
}

// a call math.js rejects or overflows on stays as written, so solving refuses it
function hasFiniteValue(node: MathNode): boolean {
  try {
    const value: unknown = evaluate(node.toString())
    if (typeof value === 'number') return Number.isFinite(value)
    const { re, im } = value as { re?: unknown; im?: unknown }
    return Number.isFinite(re) && Number.isFinite(im)
  } catch {
    return false
  }
}

// a call whose arguments name no variable: its value is a constant, so Compute Engine can read it exactly
const hasVariable = (node: MathNode): boolean => {
  let found = false
  node.traverse((n, path) => {
    if (isSymbolNode(n) && path !== 'fn' && n.name !== 'pi' && n.name !== 'e') found = true
  })
  return found
}

/**
 * Rewrites math.js calls that Compute Engine would leave unevaluated, cbrt(-2) among them, as its own calls.
 * Only for solving: diff, expand and factor would then read a negative Root as the real root, not math.js's principal value.
 */
function lowerSolverCalls(node: MathNode): MathNode {
  return node.transform((n) => {
    if (!isFunctionNode(n) || !isSymbolNode(n.fn)) return n
    const args = n.args.map(lowerSolverCalls)
    const call = args.some(hasVariable) ? undefined : solverCall(n.fn.name, args)
    // always a new node: transform walks into a node returned as it came, a second time at each depth
    return call && hasFiniteValue(n) ? call : new CallNode(n.fn.name, args)
  })
}

/** MathJSON of a math.js AST for solving: the constant calls Compute Engine cannot evaluate are translated first. */
export function toSolverMathJson(node: MathNode): MathJsonExpression {
  return toMathJson(lowerSolverCalls(node))
}

/** Converts a math.js AST into MathJSON for Compute Engine, without evaluating it. */
export function toMathJson(node: MathNode, bound: Bound = NO_BOUND): MathJsonExpression {
  return convert(lowerExactCalls(node), bound)
}

function convert(node: MathNode, bound: Bound): MathJsonExpression {
  if (isConstantNode(node)) return convertConstant(node.value)
  if (isSymbolNode(node)) return symbolName(node.name, bound)
  if (isParenthesisNode(node)) return convert(node.content, bound)
  if (isOperatorNode(node)) return convertOperator(node, bound)
  if (isFunctionNode(node)) return convertFunction(node, bound)
  if (isArrayNode(node)) return ['List', ...node.items.map((item) => convert(item, bound))]
  throw new Error(`Unsupported math.js node: ${node.type}`)
}

/** A name the symbolic engine calls: a function it maps a math.js name to, or one of its operators. */
export function isEngineFunction(name: string): boolean {
  if (FUNCTION_NAMES.has(name)) return true
  const definition = engine.lookupDefinition(name)
  return definition !== undefined && 'operator' in definition
}

/** A name the symbolic engine gives a value: its constants, and names such as Half. */
export function hasEngineValue(name: string): boolean {
  if (CONSTANT_NAMES.has(name)) return true
  const definition = engine.lookupDefinition(name)
  return definition !== undefined && 'value' in definition
}

function symbolName(name: string, bound: Bound): string {
  if (bound.has(name)) return name
  // a unit outside a quantity is named by its unit, as `m` in m/s
  const unit = unitOf(name, bound)
  if (unit !== undefined) return unit
  const constant = CONSTANT_NAMES.get(name)
  if (constant) return constant
  if (hasEngineValue(name))
    throw new ReservedNameError(`"${name}" is reserved by the symbolic engine`)
  return name
}

function convertConstant(value: unknown): number {
  if (typeof value === 'number') return value
  throw new Error(`Unsupported math.js constant of type ${typeof value}: ${String(value)}`)
}

function convertOperator(node: AnyOperatorNode, bound: Bound): MathJsonExpression {
  const quantity = quantityOf(node, bound)
  if (quantity) return ['Quantity', quantity.amount, quantity.unit]
  if (node.fn === 'to') return convertUnitConversion(node.args, bound)
  if (node.fn === 'unaryMinus') return ['Negate', convert(node.args[0], bound)]
  if (node.fn === 'factorial') return ['Factorial', convert(node.args[0], bound)]
  const head = OPERATOR_NAMES.get(node.fn)
  if (!head) throw new Error(`Unsupported math.js operator: ${node.fn}`)
  return [head, ...node.args.map((arg) => convert(arg, bound))]
}

function convertUnitConversion(args: readonly MathNode[], bound: Bound): MathJsonExpression {
  const target = unitExpression(args[1], bound)
  if (target === undefined) throw new Error('The target of "to" must be a unit')
  return ['UnitConvert', convert(args[0], bound), target]
}

interface Quantity {
  readonly amount: number
  readonly unit: MathJsonExpression
}

/**
 * A number scaled by a unit, folded across the `*` and `/` chain that math.js
 * parses for `3 m/s` as `(3 m) / s`. The unit may be compound.
 */
function quantityOf(node: AnyOperatorNode, bound: Bound): Quantity | undefined {
  const head = UNIT_HEADS.get(node.fn)
  const [left, right] = node.args
  const unit = unitExpression(right, bound)
  if (!head || unit === undefined) return undefined
  if (isConstantNode(left) && typeof left.value === 'number') {
    return head === 'Multiply' ? { amount: left.value, unit } : undefined
  }
  if (!isOperatorNode(left)) return undefined
  const inner = quantityOf(left, bound)
  return inner && { amount: inner.amount, unit: [head, inner.unit, unit] }
}

/** A unit expression is a unit name, or products, quotients and powers of them. */
function unitExpression(node: MathNode | undefined, bound: Bound): MathJsonExpression | undefined {
  if (!node) return undefined
  if (isSymbolNode(node)) return unitOf(node.name, bound)
  if (isParenthesisNode(node)) return unitExpression(node.content, bound)
  if (!isOperatorNode(node)) return undefined
  const [left, right] = node.args
  if (node.fn === 'pow') return powerOfUnit(left, right, bound)
  const head = UNIT_HEADS.get(node.fn)
  if (!head) return undefined
  const leftUnit = unitExpression(left, bound)
  const rightUnit = unitExpression(right, bound)
  return leftUnit !== undefined && rightUnit !== undefined ? [head, leftUnit, rightUnit] : undefined
}

function powerOfUnit(
  base: MathNode,
  exponent: MathNode,
  bound: Bound,
): MathJsonExpression | undefined {
  const unit = unitExpression(base, bound)
  if (unit === undefined || !isConstantNode(exponent) || typeof exponent.value !== 'number') {
    return undefined
  }
  return ['Power', unit, exponent.value]
}

function convertFunction(node: FunctionNode, bound: Bound): MathJsonExpression {
  const name = isSymbolNode(node.fn) ? node.fn.name : undefined
  if (name === undefined) throw new Error('Only named functions can be called')
  const args = node.args.map((arg) => convert(arg, bound))
  const degrees = DEGREE_FUNCTIONS.get(name)
  if (degrees && args.length === degrees.arity) return degrees.convert(args)
  const plain = radianNameOf(name)
  if (plain === 'log') return args.length === 1 ? ['Ln', args[0]] : ['Log', ...args]
  if (plain === 'log10') return ['Log', args[0], 10]
  const reciprocalOf = RECIPROCAL_FUNCTIONS.get(plain)
  if (reciprocalOf && args.length === 1) return reciprocal([reciprocalOf, args[0]])
  // Compute Engine's hypot takes two arguments
  if (plain === 'hypot' && args.length >= 2)
    return args.slice(1).reduce<MathJsonExpression>((sum, arg) => ['Hypot', sum, arg], args[0])
  const head = FUNCTION_NAMES.get(plain) ?? plain
  return [head, ...args]
}
