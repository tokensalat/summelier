import type { MathNode } from 'mathjs'
import { expand, funcOf, type Vars } from '../engine.ts'
import {
  isBigNumber,
  isConstantNode,
  isFunctionNode,
  isOperatorNode,
  isParenthesisNode,
  isSymbolNode,
  parseExactly,
  Unit,
  UNIT_MARK,
} from '../math.ts'

/**
 * The input as a tree SymPy builds its expression from. A number is its typed digits, so it stays exact; a name
 * is a symbol; `op` and `fn` are the operators and functions SymPy computes.
 */
export type Tree =
  | { readonly num: string }
  | { readonly sym: string }
  | { readonly const: 'pi' | 'e' | 'i' }
  | { readonly op: string; readonly args: readonly Tree[] }
  | { readonly fn: string; readonly args: readonly Tree[] }

// each function SymPy computes, with the number of arguments it takes; a degree name reads its argument in degrees
const FUNCTIONS: ReadonlyMap<string, readonly number[]> = new Map([
  ['sqrt', [1]],
  ['abs', [1]],
  ['exp', [1]],
  ['ln', [1]],
  ['log', [1, 2]],
  ['log10', [1]],
  ['sin', [1]],
  ['cos', [1]],
  ['tan', [1]],
  ['asin', [1]],
  ['acos', [1]],
  ['atan', [1]],
  ['sinh', [1]],
  ['cosh', [1]],
  ['tanh', [1]],
  ['sin_deg', [1]],
  ['cos_deg', [1]],
  ['tan_deg', [1]],
  ['asin_deg', [1]],
  ['acos_deg', [1]],
  ['atan_deg', [1]],
])

// a trigonometric name written with _rad is the radian function
const RADIAN_SUFFIXED = new Set(['sin', 'cos', 'tan', 'asin', 'acos', 'atan'])

// operators SymPy computes, with the name the tree gives them
const OPERATORS: ReadonlyMap<string, { readonly op: string; readonly arity: number }> = new Map([
  ['add', { op: 'add', arity: 2 }],
  ['subtract', { op: 'sub', arity: 2 }],
  ['multiply', { op: 'mul', arity: 2 }],
  ['divide', { op: 'div', arity: 2 }],
  ['pow', { op: 'pow', arity: 2 }],
  ['unaryMinus', { op: 'neg', arity: 1 }],
  ['unaryPlus', { op: '', arity: 1 }],
  ['factorial', { op: 'fact', arity: 1 }],
])

// names math.js or the calculator reads as values, not as symbols
const RESERVED = new Set([
  'E',
  'PI',
  'I',
  'Infinity',
  'NaN',
  'null',
  'undefined',
  'true',
  'false',
  'version',
  'tau',
  'phi',
  'LN2',
  'LN10',
  'LOG2E',
  'LOG10E',
  'SQRT1_2',
  'SQRT2',
])

// a literal's exponent or digit count past this is left to the calculator: writing it out takes too long or too much
// memory, and SymPy cannot read a text this long
const LITERAL_DIGITS = 4000

function literalTree(value: { readonly e: number; toFixed(): string }): Tree | undefined {
  if (Math.abs(value.e) > LITERAL_DIGITS) return undefined
  const text = value.toFixed()
  return text.length > LITERAL_DIGITS ? undefined : { num: text }
}

function symbolTree(name: string): Tree | undefined {
  if (name === 'pi' || name === 'e' || name === 'i') return { const: name }
  if (RESERVED.has(name) || FUNCTIONS.has(name) || name.startsWith(UNIT_MARK)) return undefined
  if (Unit.isValuelessUnit(name)) return undefined
  return { sym: name }
}

function callTree(node: MathNode, vars: Vars): Tree | undefined {
  if (!isFunctionNode(node) || !isSymbolNode(node.fn)) return undefined
  const name = node.fn.name
  if (funcOf(vars, name, parseExactly)) return undefined
  const args = node.args.map((arg) => treeOf(arg, vars))
  if (args.some((arg) => arg === undefined)) return undefined
  const given = args as Tree[]
  const suffixed = name.endsWith('_rad') ? name.slice(0, -'_rad'.length) : undefined
  const radian = suffixed !== undefined && RADIAN_SUFFIXED.has(suffixed) ? suffixed : name
  const arities = FUNCTIONS.get(radian)
  if (!arities || !arities.includes(given.length)) return undefined
  return { fn: radian, args: given }
}

function operatorTree(node: MathNode, vars: Vars): Tree | undefined {
  if (!isOperatorNode(node)) return undefined
  const known = OPERATORS.get(node.fn)
  if (!known || known.arity !== node.args.length) return undefined
  const args = node.args.map((arg) => treeOf(arg, vars))
  if (args.some((arg) => arg === undefined)) return undefined
  const given = args as Tree[]
  if (known.op === '') return given[0]
  return { op: known.op, args: given }
}

// `vars` only tells a user function name apart: the engine has already put every stored value in place
function treeOf(node: MathNode, vars: Vars): Tree | undefined {
  if (isParenthesisNode(node)) return treeOf(node.content, vars)
  if (isConstantNode(node)) return isBigNumber(node.value) ? literalTree(node.value) : undefined
  if (isSymbolNode(node)) {
    if (funcOf(vars, node.name, parseExactly)) return undefined
    return symbolTree(node.name)
  }
  if (isFunctionNode(node)) return callTree(node, vars)
  if (isOperatorNode(node)) return operatorTree(node, vars)
  return undefined
}

/**
 * The tree of a typed expression, with the values of its variables and user functions put in by the engine's own
 * expansion. Undefined when any part is outside what SymPy computes here: units, strings, lists, comparisons, other
 * functions, commands, a bare user function name, or anything the engine refuses (wrong arity, missing ans, text it
 * cannot read). Numbers keep the digits typed.
 */
export function sympyTreeOf(text: string, vars: Vars): Tree | undefined {
  try {
    return treeOf(expand(parseExactly(text), vars, parseExactly), vars)
  } catch {
    return undefined
  }
}
