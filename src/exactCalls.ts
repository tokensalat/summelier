import {
  FunctionNode,
  isFunctionNode,
  isSymbolNode,
  OperatorNode,
  ParenthesisNode,
} from './math.ts'
import type { FunctionNode as FunctionCall, MathNode } from 'mathjs'

const EXACT_CALLS: ReadonlySet<string> = new Set(['fraction', 'bignumber'])

const isExactCall = (node: MathNode): node is FunctionCall =>
  isFunctionNode(node) && isSymbolNode(node.fn) && EXACT_CALLS.has(node.fn.name)

/** fraction(a, b) is the division a/b, and fraction(a) or bignumber(a) is a: plain arithmetic, which Compute Engine reads exactly. */
function lowerCall(call: FunctionCall): MathNode {
  const args = call.args.map(lowerExactCalls)
  if (call.fn.name === 'fraction' && args.length === 2)
    return new ParenthesisNode(new OperatorNode('/', 'divide', args))
  return args.length === 1 ? args[0] : new FunctionNode(call.fn.name, args)
}

/** Rewrites fraction and bignumber calls as plain divisions, so a symbolic step reads them as typed. */
export function lowerExactCalls(node: MathNode): MathNode {
  return node.transform((n) => (isExactCall(n) ? lowerCall(n) : n))
}
