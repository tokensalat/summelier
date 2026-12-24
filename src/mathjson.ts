import { ComputeEngine, type MathJsonExpression } from '@cortex-js/compute-engine'
import {
  isArrayNode,
  isConstantNode,
  isFunctionNode,
  isOperatorNode,
  isParenthesisNode,
  isSymbolNode,
  unitNameOf,
} from './math.ts'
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

/** Converts a math.js AST into MathJSON for Compute Engine, without evaluating it. */
export function toMathJson(node: MathNode, bound: Bound = NO_BOUND): MathJsonExpression {
  return convert(node, bound)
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
  if (name === 'log') return args.length === 1 ? ['Ln', args[0]] : ['Log', ...args]
  if (name === 'log10') return ['Log', args[0], 10]
  const head = FUNCTION_NAMES.get(name) ?? name
  return [head, ...args]
}
