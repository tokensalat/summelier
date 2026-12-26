import type { BigNumber, Fraction, FunctionNode, MathNode } from 'mathjs'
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
  'mod',
  'unaryMinus',
  'unaryPlus',
])

/** Whole-number functions of two whole numbers that are computed exactly, as `a mod b` is. */
export const INTEGER_FUNCTIONS: ReadonlySet<string> = new Set(['mod', 'gcd', 'lcm', 'combinations'])

/** The built-in functions whose calls are computed exactly; a user function of one of these names shadows it. */
export const EXACT_FUNCTIONS: readonly string[] = ['fraction', ...INTEGER_FUNCTIONS]

/** A number literal that is finite and within the digit cap, so its exact value can be held. */
const isPlainLiteral = (value: unknown): value is BigNumber =>
  isBigNumber(value) && value.isFinite() && Math.abs(value.e) <= MAX_DIGITS

/** A call of fraction with one or two arguments, or of a whole-number function with two. */
function isPlainCall(node: FunctionNode): boolean {
  if (!isSymbolNode(node.fn)) return false
  const { name } = node.fn
  const arity = node.args.length
  const accepted =
    name === 'fraction' ? arity === 1 || arity === 2 : INTEGER_FUNCTIONS.has(name) && arity === 2
  return accepted && node.args.every(isPlainRational)
}

/** Number literals with +, -, *, /, mod, unary minus, brackets and calls of fraction, mod, gcd, lcm, combinations: no names, so the value is exact. */
function isPlainRational(node: MathNode): boolean {
  if (isConstantNode(node)) return isPlainLiteral(node.value)
  if (isParenthesisNode(node)) return isPlainRational(node.content)
  if (isFunctionNode(node)) return isPlainCall(node)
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
    case 'mod':
      return integerValue('mod', [first, second], budget)
    default:
      return undefined
  }
}

const magnitude = (whole: bigint): bigint => (whole < 0n ? -whole : whole)

/** The whole number a value is, or undefined when it has a fraction. */
const wholeOf = (value: Fraction): bigint | undefined =>
  BigInt(value.d) === 1n ? BigInt(value.s) * BigInt(value.n) : undefined

/** The remainder with the sign of the divisor, as math.js's mod gives it. */
const remainderOf = (dividend: bigint, divisor: bigint): bigint => {
  const remainder = dividend % divisor
  return remainder !== 0n && remainder < 0n !== divisor < 0n ? remainder + divisor : remainder
}

function greatestCommonDivisor(first: bigint, second: bigint): bigint {
  let [x, y] = [magnitude(first), magnitude(second)]
  while (y !== 0n) [x, y] = [y, x % y]
  return x
}

/** n taken k, built up one factor at a time; n is within the digit cap, so the loop is short. */
function combinationsOf(n: bigint, k: bigint): bigint | undefined {
  if (k < 0n || k > n || n > BigInt(MAX_DIGITS)) return undefined
  const taken = k < n - k ? k : n - k
  let count = 1n
  for (let step = 1n; step <= taken; step++) count = (count * (n - taken + step)) / step
  return count
}

/** The value of a whole-number function of two whole numbers, or undefined where math.js is left to answer. */
function integerValue(
  fn: string,
  [first, second]: readonly Fraction[],
  budget: Budget,
): Fraction | undefined {
  const a = wholeOf(first)
  const b = wholeOf(second)
  if (a === undefined || b === undefined) return undefined
  const result = integerResult(fn, a, b)
  return result === undefined ? undefined : charged(fraction(result.toString()), budget)
}

function integerResult(fn: string, a: bigint, b: bigint): bigint | undefined {
  switch (fn) {
    case 'mod':
      return b === 0n ? undefined : remainderOf(a, b)
    case 'gcd':
      return greatestCommonDivisor(a, b)
    case 'lcm':
      return a === 0n || b === 0n ? 0n : (magnitude(a) / greatestCommonDivisor(a, b)) * magnitude(b)
    case 'combinations':
      return combinationsOf(a, b)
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

/** A call of fraction, or of a whole-number function, on values that are each held. */
function callValue(
  name: string,
  values: readonly (Fraction | undefined)[],
  budget: Budget,
): Fraction | undefined {
  if (name === 'fraction') return fractionValue(values, budget)
  return allKnown(values) ? integerValue(name, values, budget) : undefined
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
    return isSymbolNode(node.fn)
      ? callValue(
          node.fn.name,
          node.args.map((arg) => valueOf(arg, budget)),
          budget,
        )
      : undefined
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
