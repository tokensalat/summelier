import {
  FunctionNode,
  isConstantNode,
  isFunctionNode,
  isSymbolNode,
  OperatorNode,
  ParenthesisNode,
  parse,
} from './math.ts'
import type { FunctionNode as FunctionCall, MathNode } from 'mathjs'

const EXACT_CALLS: ReadonlySet<string> = new Set(['fraction', 'bignumber'])

// text that is a whole number, a decimal or a fraction, such as 3, -0.5 or 1/3
const NUMBER_TEXT = /^\s*[-+]?\d+(\.\d+)?(\s*\/\s*[-+]?\d+)?\s*$/

const isExactCall = (node: MathNode): node is FunctionCall =>
  isFunctionNode(node) && isSymbolNode(node.fn) && EXACT_CALLS.has(node.fn.name)

/** A numeric string argument is read as the number it spells; any other argument is lowered like the rest. */
function argumentOf(node: MathNode): MathNode {
  const text: unknown = isConstantNode(node) ? node.value : undefined
  if (typeof text === 'string' && NUMBER_TEXT.test(text)) return parse(text.trim())
  return lowerExactCalls(node)
}

/** fraction(a, b) is the division a/b, and fraction(a) or bignumber(a) is a: plain arithmetic, which Compute Engine reads exactly. */
function lowerCall(call: FunctionCall): MathNode {
  const args = call.args.map(argumentOf)
  if (call.fn.name === 'fraction' && args.length === 2)
    return new ParenthesisNode(new OperatorNode('/', 'divide', args))
  return args.length === 1 ? args[0] : new FunctionNode(call.fn.name, args)
}

/** Rewrites fraction and bignumber calls as plain numbers and divisions, so a symbolic step reads them as typed. */
export function lowerExactCalls(node: MathNode): MathNode {
  return node.transform((n) => (isExactCall(n) ? lowerCall(n) : n))
}
