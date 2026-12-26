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

/** Digits one number may have to be compared exactly; a longer one keeps the tolerant comparison. */
const MAX_DIGITS = 2000

/** Digits all the numbers of one equation may have together, so a long sum stops early. */
const BUDGET_DIGITS = 20000

/** The digits an equation has left to spend on its exact values, and whether a value has passed 2^53. */
interface Budget {
  digits: number
  wide: boolean
}

const newBudget = (): Budget => ({ digits: BUDGET_DIGITS, wide: false })

const PLAIN_OPERATORS: ReadonlySet<string> = new Set([
  'add',
  'subtract',
  'multiply',
  'divide',
  'pow',
  'unaryMinus',
  'unaryPlus',
])

/** A number literal that is finite and within the digit cap, so its exact value can be held. */
const isPlainLiteral = (value: unknown): value is BigNumber =>
  isBigNumber(value) && value.isFinite() && Math.abs(value.e) <= MAX_DIGITS

/** Number literals with +, -, *, /, unary minus, brackets, fraction() and a power: no names, so the value is exact. */
function isPlainRational(node: MathNode): boolean {
  if (isConstantNode(node)) return isPlainLiteral(node.value)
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

/** The value, charged to the budget, or undefined when it is over the digit cap or the budget left. */
function charged(value: Fraction, budget: Budget): Fraction | undefined {
  const digits = digitsOf(value)
  if (digits > MAX_DIGITS || digits > budget.digits) return undefined
  budget.digits -= digits
  if (value.abs().compare(Number.MAX_SAFE_INTEGER) > 0) budget.wide = true
  return value
}

/**
 * A power whose base is 0, 1 or -1 has a value at once, whatever its exponent; any other base needs its digits
 * to fit. Undefined where the value is not held: a negative power of zero, or a power past the cap.
 */
function powerValue(base: Fraction, exponent: Fraction, budget: Budget): Fraction | undefined {
  if (Number(exponent.d) !== 1) return undefined
  const count = exponent.valueOf()
  if (base.equals(0)) return count < 0 ? undefined : fraction(count === 0 ? 1 : 0)
  if (base.equals(1)) return fraction(1)
  if (base.equals(-1)) return fraction(BigInt(exponent.n) % 2n === 0n ? 1 : -1)
  if (Math.abs(count) > MAX_DIGITS || digitsOf(base) * Math.abs(count) > MAX_DIGITS)
    return undefined
  return charged(base.pow(count), budget)
}

function binaryValue(
  fn: string,
  [first, second]: readonly Fraction[],
  budget: Budget,
): Fraction | undefined {
  switch (fn) {
    case 'add':
      return charged(first.add(second), budget)
    case 'subtract':
      return charged(first.sub(second), budget)
    case 'multiply':
      return charged(first.mul(second), budget)
    case 'divide':
      return second.equals(0) ? undefined : charged(first.div(second), budget)
    case 'pow':
      return powerValue(first, second, budget)
    default:
      return undefined
  }
}

const allKnown = (values: readonly (Fraction | undefined)[]): values is readonly Fraction[] =>
  values.every((value) => value !== undefined)

function operatorValue(
  fn: string,
  values: readonly (Fraction | undefined)[],
  budget: Budget,
): Fraction | undefined {
  if (!allKnown(values)) return undefined
  if (fn === 'unaryMinus') return values[0].neg()
  if (fn === 'unaryPlus') return values[0]
  return binaryValue(fn, values, budget)
}

/** fraction(n) is n, and fraction(a, b) is a/b, each exact. */
function fractionValue(
  values: readonly (Fraction | undefined)[],
  budget: Budget,
): Fraction | undefined {
  if (!allKnown(values)) return undefined
  return values.length === 1 ? values[0] : binaryValue('divide', values, budget)
}

/**
 * The exact value of a plain node, or undefined where it has none held: a division by zero, a power whose exponent
 * is not a whole number, or a value past the digit cap or the budget. Those keep the tolerant comparison.
 */
function valueOf(node: MathNode, budget: Budget): Fraction | undefined {
  if (isConstantNode(node))
    return isPlainLiteral(node.value) ? charged(fraction(node.value.toFixed()), budget) : undefined
  if (isParenthesisNode(node)) return valueOf(node.content, budget)
  if (isFunctionNode(node))
    return fractionValue(
      node.args.map((arg) => valueOf(arg, budget)),
      budget,
    )
  if (isOperatorNode(node))
    return operatorValue(
      node.fn,
      node.args.map((arg) => valueOf(arg, budget)),
      budget,
    )
  return undefined
}

/**
 * Both sides compared by their exact values, when both are number literals in plain rational arithmetic; undefined
 * when a side has a name or anything else, or a value is too long to hold, which keeps the tolerant comparison.
 */
export function equalExactly(sides: readonly [MathNode, MathNode]): boolean | undefined {
  if (!sides.every(isPlainRational)) return undefined
  const budget = newBudget()
  const [left, right] = sides.map((side) => valueOf(side, budget))
  if (left === undefined || right === undefined) return undefined
  return left.equals(right)
}

/** The exact value of a plain rational, and whether a literal or a step along the way passed 2^53. Undefined where none is held. */
export function exactValueOf(node: MathNode): { value: Fraction; wide: boolean } | undefined {
  if (!isPlainRational(node)) return undefined
  const budget = newBudget()
  const value = valueOf(node, budget)
  return value === undefined ? undefined : { value, wide: budget.wide }
}
