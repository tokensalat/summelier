import type { BigNumber, Fraction, MathNode } from 'mathjs'
import {
  fraction,
  isBigNumber,
  isConstantNode,
  isFunctionNode,
  isOperatorNode,
  isParenthesisNode,
  isSymbolNode,
} from './math.ts'

/** Digits a number may have and still be held and compared exactly; a power past it would take too long. */
const MAX_EXACT_DIGITS = 10_000

/** A plain number too large to compare exactly. The hint is shown under the error, as for any other refusal. */
export class TooLargeToCompare extends Error {
  readonly hint = 'Use a smaller number or exponent, e.g. 10^20 rather than 10^10^9.'

  constructor() {
    super('Too large to compare exactly')
  }
}

const PLAIN_OPERATORS: ReadonlySet<string> = new Set([
  'add',
  'subtract',
  'multiply',
  'divide',
  'pow',
  'unaryMinus',
  'unaryPlus',
])

/** Number literals with +, -, *, /, unary minus, brackets, fraction() and a power: arithmetic whose value is exact. */
function isPlainRational(node: MathNode): boolean {
  if (isConstantNode(node)) return isBigNumber(node.value)
  if (isParenthesisNode(node)) return isPlainRational(node.content)
  if (isFunctionNode(node))
    return (
      isSymbolNode(node.fn) &&
      node.fn.name === 'fraction' &&
      (node.args.length === 1 || node.args.length === 2) &&
      node.args.every(isPlainRational)
    )
  if (isOperatorNode(node)) return PLAIN_OPERATORS.has(node.fn) && node.args.every(isPlainRational)
  return false
}

const digitsOf = (value: Fraction): number =>
  Math.max(value.n.toString().length, value.d.toString().length)

function bounded(value: Fraction): Fraction {
  if (digitsOf(value) > MAX_EXACT_DIGITS) throw new TooLargeToCompare()
  return value
}

const isZero = (value: Fraction): boolean => Number(value.n) === 0

/** A typed literal as its exact fraction: its digits are kept, so 0.1 is one tenth and not a double near it. */
function literalValue(value: BigNumber): Fraction {
  if (Math.abs(value.e) > MAX_EXACT_DIGITS) throw new TooLargeToCompare()
  return bounded(fraction(value.toFixed()))
}

/** A power with an integer exponent; undefined where the base is zero and the power negative. */
function powerValue(base: Fraction, exponent: Fraction): Fraction | undefined {
  if (Number(exponent.d) !== 1) return undefined
  const count = exponent.valueOf()
  if (Math.abs(count) > MAX_EXACT_DIGITS) throw new TooLargeToCompare()
  if (isZero(base) && count < 0) return undefined
  if (digitsOf(base) * Math.abs(count) > MAX_EXACT_DIGITS) throw new TooLargeToCompare()
  return bounded(base.pow(count))
}

const allKnown = (values: readonly (Fraction | undefined)[]): values is readonly Fraction[] =>
  values.every((value) => value !== undefined)

function binaryValue(fn: string, first: Fraction, second: Fraction): Fraction | undefined {
  switch (fn) {
    case 'add':
      return bounded(first.add(second))
    case 'subtract':
      return bounded(first.sub(second))
    case 'multiply':
      return bounded(first.mul(second))
    case 'divide':
      return isZero(second) ? undefined : bounded(first.div(second))
    case 'pow':
      return powerValue(first, second)
    default:
      return undefined
  }
}

function operatorValue(
  fn: string,
  values: readonly (Fraction | undefined)[],
): Fraction | undefined {
  if (!allKnown(values)) return undefined
  if (fn === 'unaryMinus') return values[0].neg()
  if (fn === 'unaryPlus') return values[0]
  return binaryValue(fn, values[0], values[1])
}

/** fraction(n) is n, and fraction(a, b) is a/b, each exact. */
function fractionValue(values: readonly (Fraction | undefined)[]): Fraction | undefined {
  if (!allKnown(values)) return undefined
  return values.length === 1 ? values[0] : binaryValue('divide', values[0], values[1])
}

/**
 * The exact value of a plain node; undefined where it has none this module computes: a division by zero, or a
 * power whose exponent is not a whole number. Those keep the tolerant comparison they had.
 */
function valueOf(node: MathNode): Fraction | undefined {
  if (isConstantNode(node)) return isBigNumber(node.value) ? literalValue(node.value) : undefined
  if (isParenthesisNode(node)) return valueOf(node.content)
  if (isFunctionNode(node)) return fractionValue(node.args.map(valueOf))
  if (isOperatorNode(node)) return operatorValue(node.fn, node.args.map(valueOf))
  return undefined
}

/**
 * Both sides compared by their exact values, when both are plain rational arithmetic read with the digits typed;
 * undefined when either side is anything else, which keeps the tolerant comparison.
 */
export function equalExactly(sides: readonly [MathNode, MathNode]): boolean | undefined {
  if (!sides.every(isPlainRational)) return undefined
  const [left, right] = sides.map(valueOf)
  if (left === undefined || right === undefined) return undefined
  return left.equals(right)
}
