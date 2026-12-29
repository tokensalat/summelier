import { ComputeEngine, type Expression } from '@cortex-js/compute-engine'
import {
  abs,
  complex,
  ConstantNode,
  equal,
  evaluate,
  exactNumericText,
  exactSymbolicText,
  exactTex,
  FunctionNode,
  formatValue,
  fraction,
  isAccessorNode,
  isArrayNode,
  isComplex,
  isConstantNode,
  isFunctionAssignmentNode,
  isFunctionNode,
  isMatrix,
  isOperatorNode,
  isParenthesisNode,
  isSymbolNode,
  isSingleLetterUnit,
  isUnit,
  OperatorNode,
  ParenthesisNode,
  parse,
  parseExactly,
  SymbolNode,
  terminatesAsDecimal,
  subtract,
  Unit,
  UNIT_MARK,
  unitNameOf,
} from './math.ts'
import { typedText, type TypedText } from './percent.ts'
import { readOperators, readPrefixes } from './prefix.ts'
import {
  isReservedTrigName,
  radianCallMarks,
  radianCallsText,
  radianText,
  translate,
  type Angle,
  type Owned,
} from './degrees.ts'

export type { Angle } from './degrees.ts'
import type {
  Fraction,
  FunctionAssignmentNode,
  MathNode,
  MathNumericType,
  MathType,
  OperatorNode as OperatorNodeType,
  OperatorNodeFn,
  OperatorNodeOp,
  UnitPrefix,
} from 'mathjs'
import {
  COMMANDS,
  differentiate,
  expandAll,
  factorize,
  simplifyAll,
  foldedExpression,
  roundedRoot,
  conditionalLatex,
  symbolicText,
  rootText,
  findCalls,
  integrate,
  limit,
  maskCode,
  maskForSplitting,
  maskComments,
  numericBound,
  rolesOf,
  PARAMETER_VALUES,
  unknownHead,
  type Argument,
  type Call,
  type CommandName,
  type Exact,
  type Problem,
  type Roles,
} from './cas.ts'
import { EXACT_FUNCTIONS, INTEGER_FUNCTIONS, equalExactly, exactValueOf } from './exactEquality.ts'
import { lowerExactCalls } from './exactCalls.ts'
import { isEvaluable } from './mathtext.ts'
import { parsesTex } from './tex.ts'
import {
  hasEngineValue,
  isUnitName,
  NO_BOUND,
  ReservedNameError,
  toMathJson,
  toSolverMathJson,
  type Bound,
} from './mathjson.ts'
import { markRadianHeads, typeset, type Names } from './typeset.ts'
import { markSavedUnits } from './savedUnits.ts'

/** Defined names → expression string (already fully expanded); functions are stored as `f(x) = body`. */
export type Vars = Record<string, string>

export interface Entry {
  input: string
  inputTex: string
  numeric: string
  symbolic: string
  symbolicTex: string
  /** What the input was: an expression, a definition or an equation. */
  kind?: 'expr' | 'def' | 'eq'
  error?: string
  /** What the user might have meant; shown under the error. */
  hint?: string
  /** Where a syntax error occurred, ready to draw. */
  where?: Where
  /**
   * The value `ans` stands for after this result, as math.js text; absent for equations and functions,
   * and empty when the value is too long to keep (a marker, so an older result is not used instead).
   */
  ans?: string
  /** The curves a command result plots, each in x as math.js text; absent when none can be drawn. */
  plot?: string[]
  /** The interval a definite integral covers, shaded under the first curve of `plot`. */
  area?: Interval
  /** The real roots of a solve, as numbers, that the graph brings into view with its plot. */
  roots?: number[]
}

/** Both ends as the text of their numbers, so an infinite end survives JSON; reversed ends are kept as given. */
export interface Interval {
  from: string
  to: string
}

/** `input` cut around an error position: `at` is the failing character (a space past the end of a line). */
export interface Where {
  before: string
  at: string
  after: string
  /** column of `at` within its line */
  col: number
  /** lines following the failing one */
  rest: string
}

export type Result = Omit<Entry, 'input' | 'error' | 'where'> & {
  define?: { name: string; expr: string }
}

const fail = (message: string, hint: string) => Object.assign(new Error(message), { hint })
const EQ = /(?<![=<>!])=(?!=)/
/** The positions of the `=` signs in `text` that are code: a sign in a comment or a string is not one. */
function equalsAt(text: string): number[] {
  return [...maskCode(text).matchAll(new RegExp(EQ.source, 'g'))].map((match) => match.index)
}
/** `text` split at its code `=` signs, as split(EQ) would split it, so a comment's sign splits nothing. */
export function splitAtEquals(text: string): string[] {
  const parts: string[] = []
  let from = 0
  for (const at of equalsAt(text)) {
    parts.push(text.slice(from, at))
    from = at + 1
  }
  parts.push(text.slice(from))
  return parts
}
/** True when the text has a definition or an equation at its top level, not `==`, in its code. */
export const hasEquation = (text: string): boolean => equalsAt(text).length > 0
// `name in {values}`, the solution set solve shows. Its values may hold braces too, so a set with them is
// matched and refused by valuesOf with a hint, rather than read as an object. Matched on the code, not a comment.
const SOLUTION_SET = /^\s*([A-Za-z_]\w*)\s+in\s*\{([\s\S]*)\}\s*$/
export const isSolutionSet = (text: string): boolean => SOLUTION_SET.test(maskComments(text))
/** An equation, a definition or a solution set: a statement that is read as typed, not as an expression. */
export const isEquationOrSet = (text: string): boolean => hasEquation(text) || isSolutionSet(text)

// math.js is the only parser and owns variables; Compute Engine only simplifies and solves.
const ce = new ComputeEngine()
const str = (n: MathNode) => n.toString({ parenthesis: 'all' })
const box = (node: MathNode, bound: Bound) => ce.expr(toMathJson(node, bound), { form: 'raw' })

/** The function stored under `name`, if it is one. */
export function funcOf(
  vars: Vars,
  name: string,
  read: (text: string) => MathNode = parse,
): FunctionAssignmentNode | undefined {
  const node = Object.hasOwn(vars, name) ? read(vars[name]) : undefined
  return node && isFunctionAssignmentNode(node) ? node : undefined
}

const ANS = 'ans'

/** `vars` with the last result as `ans`; the caller passes it alongside the variables, never stores it. */
export function withAns(vars: Vars, ans: string | undefined): Vars {
  return ans === undefined ? vars : { ...vars, [ANS]: ans }
}

/** `ans` is in `vars` only once a result exists; an empty one could not be kept. */
function readAns(vars: Vars) {
  if (!Object.hasOwn(vars, ANS))
    throw fail(
      'No previous result to use as ans',
      'Calculate something first, e.g. 2+3, then ans*2.',
    )
  if (vars[ANS] === '')
    throw fail("previous result can't be used as ans", 'Type the expression again instead of ans.')
}

/** `ans` is a name the last result fills, so it cannot be defined, called or used as a parameter. */
function reserveAns(name: string) {
  if (name === ANS)
    throw fail('"ans" is reserved for the last result', 'Use it in an expression, e.g. ans*2.')
}

/**
 * A definition cannot take a trigonometric name with _rad or _deg. Checked on the typed input, before degree
 * mode reads it, so the message names it as typed. Comments and strings are blanked first, so a ';' in them does
 * not start a statement.
 */
function reserveTrigNames(input: string) {
  for (const statement of maskCode(input).split(';')) {
    if (!hasEquation(statement)) continue
    const [lhs] = splitAtEquals(statement)
    const name = functionHead(lhs)?.name ?? /^\s*([A-Za-z_]\w*)\s*$/.exec(lhs)?.[1]
    if (name !== undefined && isReservedTrigName(name))
      throw fail(
        `"${name}" is reserved for a trigonometric function`,
        'Pick another name, e.g. sine_value.',
      )
  }
}

// the brackets round a value put in for a name or parameter, which the echo leaves out where the text reads back
const substitutions = new WeakSet<MathNode>()

function substitution(text: string, read: (text: string) => MathNode = parse): MathNode {
  const node = read(`(${text})`)
  substitutions.add(node)
  return node
}

/** `expand`, then fraction and bignumber calls written as the plain arithmetic a symbolic step reads exactly. */
export function expand(
  node: MathNode,
  vars: Vars,
  read: (text: string) => MathNode = parse,
): MathNode {
  return node.transform((n, path) => {
    if (isFunctionNode(n)) {
      const f = funcOf(vars, n.fn.name, read)
      if (f) {
        if (f.params.length !== n.args.length)
          throw fail(
            `${f.name} takes ${f.params.length} argument${f.params.length === 1 ? '' : 's'}, got ${n.args.length}`,
            `Call it like ${f.name}(${f.params.join(', ')}).`,
          )
        const args = n.args.map((a) => expand(a, vars, read))
        const body = f.expr.transform((m, p) => {
          const i = isSymbolNode(m) && p !== 'fn' ? f.params.indexOf(m.name) : -1
          return i < 0 ? m : substitution(str(args[i]), read)
        })
        return expand(body, vars, read)
      }
    }
    if (isSymbolNode(n) && path !== 'fn' && n.name === ANS) readAns(vars)
    return isSymbolNode(n) &&
      path !== 'fn' &&
      Object.hasOwn(vars, n.name) &&
      !funcOf(vars, n.name, read)
      ? substitution(vars[n.name], read)
      : n
  })
}

/** `sqrt(x) = 2` is an equation, not a redefinition of sqrt. */
export const builtin = (name: string) => {
  try {
    return typeof evaluate(name) === 'function'
  } catch {
    return false
  }
}

export const isConstant = (name: string) => {
  try {
    evaluate(name)
    return true
  } catch {
    return false
  }
}

export function unknowns(...nodes: MathNode[]): string[] {
  const names = new Set<string>()
  for (const node of nodes)
    node.traverse((n, path) => {
      if (isSymbolNode(n) && path !== 'fn' && !isConstant(n.name)) names.add(n.name)
    })
  return [...names]
}

function someNode(node: MathNode, test: (n: MathNode, path: string) => boolean): boolean {
  let found = false
  node.traverse((n, path) => {
    if (test(n, path)) found = true
  })
  return found
}

/** `in`/`to` parse to a `to` operator; a unit is a symbol isUnitName accepts. */
function involvesUnits(node: MathNode, bound: Bound): boolean {
  return someNode(
    node,
    (n, path) =>
      (isOperatorNode(n) && n.fn === 'to') ||
      (isSymbolNode(n) && path !== 'fn' && isUnitName(n.name, bound)),
  )
}

/** The value of a node math.js can evaluate, given `scope`; undefined for free symbols or unknown functions. */
function constantValue(node: MathNode, scope: Record<string, MathType> = {}): unknown {
  try {
    return node.evaluate(scope)
  } catch {
    return undefined
  }
}

/**
 * A non-integer power of a negative or complex base has several complex values, and math.js picks one.
 * Integer and half-integer powers keep Compute Engine's answer, which math.js agrees with.
 */
function isComplexPower(n: MathNode, scope: Record<string, MathType> = {}): boolean {
  if (!isOperatorNode(n) || n.fn !== 'pow') return false
  const [base, exponent] = n.args
  const power = constantValue(exponent, scope)
  if (typeof power !== 'number' || Number.isInteger(2 * power)) return false
  const value = constantValue(base, scope)
  return isComplex(value) || (typeof value === 'number' && value < 0)
}

/** math.js alone evaluates quantities, lists and complex powers; Compute Engine does not. */
const needsMathJs = (node: MathNode, bound: Bound) =>
  involvesUnits(node, bound) || someNode(node, (n) => isArrayNode(n) || isComplexPower(n))

/** `min` is also a math.js function, so a unit name that collides with one is written as `unit("min")`. */
function unitNamesAsCalls(node: MathNode): MathNode {
  const callbacks = new Set(callbacksOf(node))
  return node.transform((n, path) =>
    isSymbolNode(n) &&
    path !== 'fn' &&
    !callbacks.has(n) &&
    Unit.isValuelessUnit(n.name) &&
    builtin(n.name)
      ? new FunctionNode('unit', [new ConstantNode(n.name)])
      : n,
  )
}

/** A unit name, or products, quotients and integer powers of them, with no number in them. */
function isBareUnitTree(node: MathNode, bound: Bound): boolean {
  const bare = withoutParentheses(node)
  if (isSymbolNode(bare)) return isUnitName(bare.name, bound)
  if (!isOperatorNode(bare)) return false
  const [left, right] = bare.args
  if (bare.fn === 'pow')
    return isBareUnitTree(left, bound) && isConstantNode(right) && typeof right.value === 'number'
  return (
    (bare.fn === 'multiply' || bare.fn === 'divide') &&
    isBareUnitTree(left, bound) &&
    isBareUnitTree(right, bound)
  )
}

const countedAsOne = (unit: MathNode): MathNode =>
  new OperatorNode('*', 'multiply', [new ConstantNode(1), unit])

/** The operand with its bare unit counted as one, through any signs and brackets around it; undefined when it has none. */
function countBareUnit(node: MathNode, bound: Bound): MathNode | undefined {
  if (isBareUnitTree(node, bound)) return countedAsOne(node)
  if (isParenthesisNode(node)) return countBareUnit(node.content, bound)
  if (!isOperatorNode(node) || (node.fn !== 'unaryMinus' && node.fn !== 'unaryPlus'))
    return undefined
  const inner = countBareUnit(node.args[0], bound)
  if (inner === undefined) return undefined
  return node.fn === 'unaryMinus'
    ? new OperatorNode('-', 'unaryMinus', [inner])
    : new OperatorNode('+', 'unaryPlus', [inner])
}

/** A bare unit in a sum counts as one of it: math.js has no number to add for it, so it is written `1 * unit`. */
function bareUnitsCountOne(node: MathNode, bound: Bound): MathNode {
  return node.transform((n, _path, parent) => {
    if (parent === null || !isSum(parent)) return n
    return countBareUnit(n, bound) ?? n
  })
}

/** The value math.js gives an expression with units in it, with bare units counted as one. */
function evaluateWithUnits(node: MathNode, bound: Bound): ReturnType<MathNode['evaluate']> {
  return valueOf(unitNamesAsCalls(bareUnitsCountOne(node, bound)))
}

/** The structure a tree leaves once its brackets and implicit-product flag are dropped: only its grouping. */
function groupingOf(node: MathNode): unknown {
  if (isParenthesisNode(node)) return groupingOf(node.content)
  if (isOperatorNode(node)) return { fn: node.fn, args: node.args.map(groupingOf) }
  if (isFunctionNode(node)) return { fn: node.fn.name, args: node.args.map(groupingOf) }
  if (isSymbolNode(node)) return { name: node.name }
  if (isConstantNode(node)) return { value: node.value }
  if (isArrayNode(node)) return { items: node.items.map(groupingOf) }
  return { text: node.toString() }
}

/** Two trees that group their operands alike, whatever brackets or implicit-product flags they carry. */
export const sameGrouping = (a: MathNode, b: MathNode): boolean =>
  JSON.stringify(groupingOf(a)) === JSON.stringify(groupingOf(b))

// with implicit products hidden, math.js writes a name before a bracket as a call, as in aa(75), so SHOWN writes *
const HIDDEN = { parenthesis: 'keep', implicit: 'hide' } as const
const SHOWN = { parenthesis: 'keep', implicit: 'show' } as const

/** Whether `text`, read back by the checked parser, groups as `node` does. */
function readsBack(text: string, node: MathNode): boolean {
  try {
    return sameGrouping(parseAt(text), node)
  } catch {
    return false
  }
}

// the operands an operator takes brackets round, tried in turn: the right one, the left one, then both
const BRACKETINGS: readonly (readonly number[])[] = [[1], [0], [0, 1]]

function withBrackets(
  operator: OperatorNodeType<OperatorNodeOp, OperatorNodeFn>,
  indices: readonly number[],
): OperatorNodeType<OperatorNodeOp, OperatorNodeFn> {
  const args = operator.args.map((arg, index) =>
    indices.includes(index) ? new ParenthesisNode(arg) : arg,
  )
  return new OperatorNode(operator.op, operator.fn, args, operator.implicit)
}

/**
 * `node` with brackets round each operand its operator would regroup in text, and no other. Operands
 * are settled first, so each operator is checked with its operands as they will read.
 */
function bracketedOperands(node: MathNode): MathNode {
  const inner = node.map(bracketedOperands)
  if (!isOperatorNode(inner) || readsBack(inner.toString(SHOWN), inner)) return inner
  for (const indices of BRACKETINGS) {
    const candidate = withBrackets(inner, indices)
    if (readsBack(candidate.toString(SHOWN), inner)) return candidate
  }
  return inner
}

/** `node` without the brackets substitution put round its values. */
function unbracketSubstitutions(node: MathNode): MathNode {
  if (isParenthesisNode(node) && substitutions.has(node))
    return unbracketSubstitutions(node.content)
  return node.map(unbracketSubstitutions)
}

/**
 * The text for `node`. Substituted values go without brackets where the text reads back; otherwise
 * math.js's own text is kept wherever it reads back, then * shows the products, then brackets do.
 */
function echoText(node: MathNode): string {
  const unbracketed = unbracketSubstitutions(node).toString(HIDDEN)
  if (readsBack(unbracketed, node)) return unbracketed
  const hidden = node.toString(HIDDEN)
  if (readsBack(hidden, node)) return hidden
  const shown = node.toString(SHOWN)
  if (readsBack(shown, node)) return shown
  return bracketedOperands(node).toString(SHOWN)
}

/** The input as written, for when math.js has no value to show. Its tex is the text's own grouping. */
function echo(node: MathNode, inputTex: string, bound: Bound): Result {
  return { inputTex, numeric: '', ...echoOf(node, bound) }
}

/** The symbolic text and its LaTeX for the input as written. */
function echoOf(node: MathNode, bound: Bound) {
  const symbolic = echoText(node)
  return { symbolic, symbolicTex: typeset(parseAt(symbolic), unknownNamesOf(node, bound)).trim() }
}

/**
 * A complex power is evaluated as the division its fraction reads as, so math.js picks the root the slash form
 * gets; every other fraction stays exact.
 */
const forMathJs = (node: MathNode): MathNode => {
  const lowered = lowerExactCalls(node)
  return someNode(lowered, (n) => isComplexPower(n)) ? lowered : node
}

/** math.js has no value for a free variable or an unknown function; any other evaluation error is a real one. */
const isUnboundName = (e: unknown): boolean =>
  /^Undefined (symbol|function)/.test((e as Error).message)

/**
 * math.js will not read a name such as `__proto__`, so it has no value either. A property read such as [1,2].x
 * is refused as it is, since its object is not a name.
 */
const isUnreadableName = (node: MathNode, e: unknown): boolean =>
  /^(No access to property|Cannot access method)/.test((e as Error).message) &&
  !someNode(node, (n) => isAccessorNode(n))

/** An evaluation error that leaves `node` without a value, so its symbolic form stands in for it. */
const hasNoValue = (node: MathNode, e: unknown): boolean =>
  isUnboundName(e) || isUnreadableName(node, e)

/**
 * The value math.js gives `node`. Where it refuses a fraction or bignumber call, the input is evaluated with that call
 * written as the plain arithmetic it reads as, as the calculator reads it everywhere else.
 */
function valueOf(node: MathNode): unknown {
  try {
    return node.evaluate()
  } catch {
    return lowerExactCalls(node).evaluate()
  }
}

/**
 * A free name hides the value of the whole input, so each call of numbers alone is still evaluated: a refusal
 * in one is a real error, not a symbolic result. A call with a name in it is left to the symbolic form.
 */
function refuseNumberCalls(node: MathNode) {
  node.traverse((n) => {
    if (!isFunctionNode(n) || n.args.some((arg) => someNode(arg, (m) => isSymbolNode(m)))) return
    try {
      n.evaluate()
    } catch (e) {
      if (!isUnboundName(e)) throw e
    }
  })
}

/** Evaluated by math.js alone, so units, list shapes and complex values survive. */
function describeWithMathJs(node: MathNode, inputTex: string, bound: Bound): Result {
  let value: unknown
  try {
    value = evaluateWithUnits(forMathJs(node), bound)
  } catch (e) {
    // a free variable or unknown function has no value yet; the input stands in for it
    if (!hasNoValue(node, e)) throw e
    refuseNumberCalls(lowerExactCalls(node))
    return echo(node, inputTex, bound)
  }
  const numeric = formatValue(value)
  // a value with no text math.js can read back shows nothing, never [object Object]
  if (numeric.includes('[object ')) return echo(node, inputTex, bound)
  if (!parses(numeric)) return { ...echo(node, inputTex, bound), numeric }
  return {
    inputTex,
    numeric,
    symbolic: numeric,
    symbolicTex: numeric && typeset(parse(numeric), bound),
  }
}

/** The names typeset in italics: the defined ones, every unknown name in `nodes`, and any given (a parameter, a command's variable). */
const namesOf = (
  vars: Vars,
  nodes: readonly MathNode[] = [],
  ...extra: (string | undefined)[]
): Names =>
  new Set([
    ...Object.keys(vars),
    ...unknowns(...nodes),
    ...extra.filter((name): name is string => name !== undefined),
  ])

/** The names a result leaves free, which are typeset in italics: the bound names and any unknown name. */
const unknownNamesOf = (node: MathNode, bound: Bound): Names =>
  new Set([...bound, ...unknowns(node)])

/** An Error node Compute Engine writes, as in 2Error(...); a name such as myError(x) is not one. */
const ERROR_NODE = /Error\((?<![A-Za-z_]\d*Error\()/

/** The symbolic form Compute Engine gives `node`, with `bound` names kept as plain symbols and unquoted. */
function symbolicOf(node: MathNode, bound: Bound) {
  const boxed = box(node, bound)
  // shortcut: Compute Engine's simplify overflows the stack on some complex roots, so show the unsimplified form; upgrade when Compute Engine fixes simplify
  const simplified = (() => {
    try {
      return boxed.simplify()
    } catch (error) {
      if (error instanceof RangeError) return boxed
      throw error
    }
  })()
  const shown = foldedExpression(simplified)
  const symbolic = symbolicText(shown)
  // a failed step leaves an Error(...) node, which is never shown: the input as typed is
  if (ERROR_NODE.test(symbolic)) return echoOf(node, bound)
  const exact = { symbolic, latex: shown.latex, numeric: '' }
  return { symbolic, symbolicTex: symbolicTexOf(exact, unknownNamesOf(node, bound)) }
}

/** The free single letters that may be units in `node`: a parameter of the function being read is not one. */
function unitLetters(node: MathNode, bound: Bound): Set<string> {
  const letters = new Set<string>()
  node.traverse((n, path) => {
    if (isSymbolNode(n) && path !== 'fn' && !bound.has(n.name) && isSingleLetterUnit(n.name))
      letters.add(n.name)
  })
  return letters
}

/** A unit letter that is a free name here, such as m in 3m. */
const isLetter = (node: MathNode, letters: ReadonlySet<string>): boolean =>
  isSymbolNode(node) && letters.has(node.name)

/** A unit letter as a name in the tree at `path`; the function part of a call is never one. */
const isUnitLetter = (node: MathNode, path: string, letters: ReadonlySet<string>): boolean =>
  isSymbolNode(node) && path !== 'fn' && letters.has(node.name)

/** The node without brackets or a minus sign, which do not change what it measures. */
function stripSign(node: MathNode): MathNode {
  if (isParenthesisNode(node)) return stripSign(node.content)
  if (isOperatorNode(node) && node.fn === 'unaryMinus') return stripSign(node.args[0])
  return node
}

const isNumber = (node: MathNode): boolean => isConstantNode(node) && typeof node.value === 'number'

/** A number times a unit letter as a whole, in either order: 3m, -3m, m*3. */
function isNumberTimesLetter(node: MathNode, letters: ReadonlySet<string>): boolean {
  const whole = stripSign(node)
  if (!isOperatorNode(whole) || whole.fn !== 'multiply') return false
  const [left, right] = whole.args.map(stripSign)
  return (
    (isNumber(left) && isLetter(right, letters)) || (isNumber(right) && isLetter(left, letters))
  )
}

/** A conversion whose target is a unit letter, as in 90 min to h. */
const isConversionToLetter = (node: MathNode, letters: ReadonlySet<string>): boolean =>
  someNode(
    node,
    (n) => isOperatorNode(n) && n.fn === 'to' && isLetter(stripSign(n.args[1]), letters),
  )

/** A real unit, such as km or @h, anywhere in `node`: a unit letter beside it is likely a unit too. */
const hasRealUnit = (node: MathNode, bound: Bound): boolean =>
  someNode(node, (n, path) => isSymbolNode(n) && path !== 'fn' && isUnitName(n.name, bound))

/**
 * The hint for input that reads a unit letter as a variable: a conversion to a letter, a letter beside a
 * real unit, or a number times a letter on its own (3m, -3m, m*3). Algebra such as 2a+4b gets none. The
 * hint is the input as typed, with its unit letters marked.
 */
function unitHintOf(
  parsed: MathNode,
  expanded: MathNode,
  bound: Bound = NO_BOUND,
): string | undefined {
  const letters = unitLetters(expanded, bound)
  if (letters.size === 0) return undefined
  const suspicious =
    hasRealUnit(expanded, bound) ||
    isConversionToLetter(expanded, letters) ||
    isNumberTimesLetter(expanded, letters)
  if (!suspicious) return undefined
  // a unit only reached by expanding a name is not in the input, so there is nothing to mark
  if (!someNode(parsed, (n, path) => isUnitLetter(n, path, letters))) return undefined
  const marked = parsed.transform((n, path) =>
    isSymbolNode(n) && isUnitLetter(n, path, letters) ? new SymbolNode(UNIT_MARK + n.name) : n,
  )
  return `Did you mean ${marked.toString()}?`
}

// a unit word is three letters or more, so a short run of letters such as dr or nm never splits or matches
const MIN_UNIT_WORD = 3

/** The lowercase unit words `text` is made of, as in bit byte for bitbyte; undefined when it is not made of units. */
function unitWordsIn(text: string): string[] | undefined {
  if (text === '') return []
  for (let end = text.length; end >= MIN_UNIT_WORD; end--) {
    const head = text.slice(0, end)
    if (!isUnitName(head, NO_BOUND)) continue
    const rest = unitWordsIn(text.slice(end))
    if (rest) return [head, ...rest]
  }
  return undefined
}

// math.js groups its prefixes (SHORT, LONG, BINARY_SHORT, ...) at run time, though its types list them flat
const prefixNames = (): string[] =>
  Object.values(Unit.PREFIXES as unknown as Record<string, Record<string, UnitPrefix>>).flatMap(
    (group) => Object.values(group).map((prefix) => prefix.name),
  )

/** Every name math.js may read as a unit: each unit with each prefix in front of it. */
function allUnitSpellings(): string[] {
  const prefixes = prefixNames()
  return Object.keys(Unit.UNITS).flatMap((unitName) => prefixes.map((prefix) => prefix + unitName))
}

let spellingsByLowercase: ReadonlyMap<string, ReadonlySet<string>> | undefined

/** The unit spellings keyed by their lowercase form, built on first use since it covers every prefix. */
function spellingsIndex(): ReadonlyMap<string, ReadonlySet<string>> {
  if (spellingsByLowercase) return spellingsByLowercase
  const index = new Map<string, Set<string>>()
  for (const spelling of allUnitSpellings()) {
    const key = spelling.toLowerCase()
    index.set(key, (index.get(key) ?? new Set<string>()).add(spelling))
  }
  spellingsByLowercase = index
  return index
}

/** Every spelling of `name` in any case that math.js keeps as a unit. */
function unitSpellingsOf(name: string): string[] {
  const spellings = [...(spellingsIndex().get(name.toLowerCase()) ?? [])]
  return spellings.filter((spelling) => isUnitName(spelling, NO_BOUND))
}

/**
 * The one unit a name is in another case, as Bit is bit. A name that matches more than one unit, as KB
 * does (kb and kB), is never hinted; nor is one shorter than a unit word, as Nm is, since it may mean
 * something else (newton-metre).
 */
function unitSpellingOf(name: string): string[] | undefined {
  const lower = name.toLowerCase()
  if (lower === name || lower.length < MIN_UNIT_WORD || !isUnitName(lower, NO_BOUND))
    return undefined
  const spellings = unitSpellingsOf(name)
  return spellings.length === 1 ? spellings : undefined
}

/** The unit words an unknown name stands for, when it is a unit in another case or units run together. */
function unitWordsOf(name: string): string[] | undefined {
  const words = unitWordsIn(name.toLowerCase())
  if (words === undefined) return undefined
  return words.length > 1 ? words : unitSpellingOf(name)
}

/**
 * The hint for an unknown name that is a unit in another case (Bit) or units run together (BitByte): the
 * input with the unit words written out. A name that is only a variable gives no hint.
 */
function unitWordsHint(parsed: MathNode, node: MathNode, bound: Bound): string | undefined {
  const words = new Map<string, string>()
  for (const name of unknowns(node)) {
    const unitWords = bound.has(name) ? undefined : unitWordsOf(name)
    if (unitWords) words.set(name, unitWords.join(' '))
  }
  const text = parsed.toString()
  const corrected = text.replace(/[A-Za-z_]\w*/g, (name) => words.get(name) ?? name)
  return words.size && corrected !== text ? `Did you mean ${corrected}?` : undefined
}

/** The hint for a unit name or a unit letter that the input reads as a variable: the unit-word hint first. */
function hintOf(parsed: MathNode, node: MathNode, bound: Bound = NO_BOUND): string | undefined {
  return unitWordsHint(parsed, node, bound) ?? unitHintOf(parsed, node, bound)
}

/**
 * A body with a parameter in it has no value to show, and math.js would read a parameter named like
 * a unit (min is minute) as that unit. Its symbolic form is given, or the input as written when math.js
 * alone can read it (units, lists, complex powers).
 */
function describe(node: MathNode, inputTex: string, bound: Bound = NO_BOUND): Result {
  const parameters = (n: MathNode, path: string) =>
    isSymbolNode(n) && path !== 'fn' && bound.has(n.name)
  const parametric = someNode(node, parameters)
  // Compute Engine reads a parameter named like its own constant (i, e) as that constant
  const shadowed = someNode(
    node,
    (n, path) => isSymbolNode(n) && parameters(n, path) && hasEngineValue(n.name),
  )
  // a fraction is judged as the division it reads as, so its power is the one the slash form gets
  const mathJsNeeded = needsMathJs(lowerExactCalls(node), bound)
  if (parametric && (shadowed || mathJsNeeded)) return echo(node, inputTex, bound)
  if (mathJsNeeded) return describeWithMathJs(node, inputTex, bound)
  if (parametric) return { inputTex, numeric: '', ...symbolicOf(node, bound) }
  let numeric = ''
  try {
    numeric = formatValue(valueOf(node))
  } catch (e) {
    // a free variable has no numeric value yet; the symbolic result still stands in for it
    if (!hasNoValue(node, e)) throw e
    refuseNumberCalls(lowerExactCalls(node))
  }
  return { inputTex, numeric, ...symbolicOf(node, bound) }
}

/** `@` marks a single-letter unit only: `@m` is the metre, and any other `@` name is refused with what to write. */
function checkMarks(node: MathNode) {
  node.traverse((n) => {
    if (!isSymbolNode(n)) return
    // a name ending in @ and a unit, as in x@m, is one symbol that is neither
    if (n.name.indexOf(UNIT_MARK) > 0)
      throw fail(
        `${UNIT_MARK} can't follow a name`,
        `Write a space before ${UNIT_MARK}, e.g. 2 x ${UNIT_MARK}m.`,
      )
    if (!n.name.startsWith(UNIT_MARK) || unitNameOf(n.name) !== undefined) return
    const unit = n.name.slice(UNIT_MARK.length)
    if (Unit.isValuelessUnit(unit))
      throw fail(
        `${UNIT_MARK} is only for single-letter units`,
        `Write ${unit} without ${UNIT_MARK}, e.g. 3 ${unit}.`,
      )
    throw fail(
      `${n.name} is not a unit`,
      `Only a single-letter unit takes ${UNIT_MARK}, e.g. 3 ${UNIT_MARK}m.`,
    )
  })
}

/** Parse `src`, which starts at `offset` within the full input, so error positions stay absolute. */
export function parseAt(src: string, offset = 0): MathNode {
  try {
    const node = parse(src)
    checkMarks(node)
    return node
  } catch (e) {
    if (typeof (e as { char?: number }).char === 'number') (e as { char: number }).char += offset
    throw e
  }
}

function define(name: string, rhs: string, offset: number, vars: Vars): Result {
  reserveAns(name)
  const parsed = parseAt(rhs, offset)
  const node = expand(parsed, vars)
  checkValues([parsed, node], vars)
  if (unknowns(node).includes(name))
    throw fail(
      `${name} is defined in terms of itself`,
      `Give ${name} a value first, or use another name.`,
    )
  const result = describe(node, `${name} = ${typeset(parsed, namesOf(vars, [parsed]))}`)
  const hint = hintOf(parsed, node)
  return {
    ...result,
    kind: 'def',
    define: { name, expr: str(node) },
    ans: answerText(node, result),
    ...(hint === undefined ? {} : { hint }),
  }
}

const CALL = /^\s*([A-Za-z_]\w*)\s*\(\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*\)\s*$/
const NAME = /^\s*[A-Za-z_]\w*\s*$/

/** `f(x, y)`: how a function is written before its `=`. */
const headText = (name: string, params: readonly string[]) => `${name}(${params.join(', ')})`

/** A lone name, bracketed or not, that is a user function: a calculation shows it rather than uses it. */
const isFunctionName = (node: MathNode, vars: Vars) => {
  const bare = withoutParentheses(node)
  return isSymbolNode(bare) && funcOf(vars, bare.name) !== undefined && !isValueName(bare.name)
}

/**
 * The function a left side defines, `f(x)`, unless it calls a built-in such as `sqrt(x)`, or a trigonometric name
 * with _rad or _deg, which reads as a built-in call.
 */
export function functionHead(lhs: string): { name: string; params: string[] } | undefined {
  const call = CALL.exec(lhs)
  if (!call || builtin(call[1]) || isReservedTrigName(call[1])) return undefined
  return { name: call[1], params: call[2].split(',').map((p) => p.trim()) }
}

/** `f(x, y) = body`: stored with its other names already expanded, parameters kept free. */
function defineFunction(name: string, params: string[], rhs: string, offset: number, vars: Vars) {
  reserveAns(name)
  params.forEach(reserveAns)
  const parsed = parseAt(rhs, offset)
  let self = false
  parsed.traverse((n, path) => {
    if (isFunctionNode(n) && n.fn.name === name && path !== 'fn') self = true
  })
  if (self)
    throw fail(
      `${name} is defined in terms of itself`,
      `Recursion isn't supported; write ${name}'s body without calling ${name}.`,
    )
  const local = Object.fromEntries(Object.entries(vars).filter(([k]) => !params.includes(k)))
  const node = expand(parsed, local)
  checkValues([parsed, node], local)
  const head = headText(name, params)
  const tex = typeset(parsed, namesOf(vars, [parsed], ...params))
  const bound = new Set(params)
  const hint = hintOf(parsed, node, bound)
  return {
    ...describe(node, `${head} = ${tex}`, bound),
    kind: 'def' as const,
    define: { name, expr: `${head} = ${str(node)}` },
    ...(hint === undefined ? {} : { hint }),
  }
}

/** For a single symbol, `solve` returns its roots as a list. */
const isRootList = (found: unknown): found is readonly Expression[] => Array.isArray(found)

/** |value| as a double; math.js gives a number only for numbers and complex values. */
function magnitude(value: MathType): number {
  const size = abs(value)
  if (typeof size !== 'number') throw new TypeError('not a number')
  return size
}

/** NaN or infinite. Lists and quantities are not judged here. */
function isBroken(value: MathType): boolean {
  const size = abs(value)
  return typeof size === 'number' && !Number.isFinite(size)
}

/** Every node of a tree except function names, which are not values. */
function subexpressions(node: MathNode): MathNode[] {
  const nodes: MathNode[] = []
  node.traverse((n, path) => {
    if (path !== 'fn') nodes.push(n)
  })
  return nodes
}

/**
 * A root is refuted only where math.js shows it is no solution: a sub-expression is undefined there
 * (a pole, 0/0, log(0)), or a branch-sensitive power differs from the other side. A root math.js
 * cannot evaluate, or one too large for a double, is kept.
 */
function refutedAt(
  l: MathNode,
  r: MathNode,
  v: string,
  root: Expression,
  parameters: Record<string, number> = {},
): boolean {
  try {
    const at = root.subs(parameters)
    const value = numericValueOf(at)
    if (!isUsable(at, value)) return false
    const scope = { ...parameters, [v]: value }
    const nodes = [l, r].flatMap(subexpressions)
    if (nodes.some((n) => isBroken(n.evaluate(scope)))) return true
    const branchSensitive = nodes.some((n) => isComplexPower(n, scope))
    return branchSensitive && equal(l.evaluate(scope), r.evaluate(scope)) !== true
  } catch {
    return false
  }
}

/** Compute Engine's numeric value of a root, in the form math.js evaluates. */
function numericValueOf(root: Expression): MathType {
  const { re, im } = root.N()
  return im === 0 ? re : complex(re, im)
}

/** Finite, and zero only when the root is exactly zero: a tiny root can underflow to 0 in a double. */
function isUsable(root: Expression, value: MathType): boolean {
  const size = magnitude(value)
  return Number.isFinite(size) && (size !== 0 || root.isSame(0) === true)
}

/**
 * An identity has every value as a root, which Compute Engine writes as a constant of integration;
 * that name is not a value the user can read, so such a root is not kept.
 */
const isArbitraryRoot = (root: Expression): boolean =>
  JSON.stringify(root.json).includes('ArbitraryConstant')

/** Roots of `l = r` for `v` that are not refuted; undefined when none remain. The equation's other unknowns may stay in a root as parameters. */
function rootsOf(l: MathNode, r: MathNode, v: string): Expression[] | undefined {
  try {
    const parameters = unknowns(l, r).filter((name) => name !== v)
    const found = ce
      .expr(['Equal', toSolverMathJson(l), toSolverMathJson(r)], { form: 'raw' })
      .canonical.solve(v)
    if (
      isRootList(found) &&
      found.every((root) => root.unknowns.every((name) => parameters.includes(name)))
    ) {
      // a parameter that makes a root a pole, or a non-solution, drops it for every value it takes
      const kept = found.filter(
        (root) =>
          !isArbitraryRoot(root) &&
          !refutedAt(l, r, v, root) &&
          PARAMETER_VALUES.every((value) =>
            parameters.every((p) => !refutedAt(l, r, v, root, { [p]: value })),
          ),
      )
      if (kept.length) return kept
    }
  } catch (e) {
    if (e instanceof ReservedNameError) throw e
    // Compute Engine throws on equations it cannot handle; the caller reports that
  }
  return undefined
}

const PERIODIC = new Set([
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'sin_deg',
  'cos_deg',
  'tan_deg',
  'cot_deg',
  'sec_deg',
  'csc_deg',
])

function callsPeriodic(...nodes: MathNode[]): boolean {
  let found = false
  for (const node of nodes)
    node.traverse((n) => {
      if (isFunctionNode(n) && PERIODIC.has(n.fn.name)) found = true
    })
  return found
}

/** A stored text must match the root's own value to this fraction; a conjugate read back does not. */
const RELATIVE_TOLERANCE = 1e-8

const isScalar = (value: unknown): value is MathNumericType =>
  typeof value === 'number' || isComplex(value)

const isFiniteScalar = (value: unknown): value is MathNumericType =>
  isScalar(value) && Number.isFinite(magnitude(value))

/** The two values differ by at most RELATIVE_TOLERANCE of the larger. */
function agreesRelatively(a: MathType, b: MathType): boolean {
  const gap = magnitude(subtract(a, b))
  return gap <= RELATIVE_TOLERANCE * Math.max(magnitude(a), magnitude(b))
}

/**
 * A stored value replaces the unknown in later input, so its text must give the root's own value,
 * and both sides must be finite there. A periodic equation has infinitely many roots, so its one
 * principal root is not the answer.
 */
function storable(l: MathNode, r: MathNode, v: string, root: Expression): boolean {
  try {
    if (callsPeriodic(l, r) || !isUsable(root, numericValueOf(root))) return false
    const value: unknown = evaluate(str(parse(root.toString())))
    if (!isFiniteScalar(value) || !agreesRelatively(value, numericValueOf(root))) return false
    const scope = { [v]: value }
    return isFiniteScalar(l.evaluate(scope)) && isFiniteScalar(r.evaluate(scope))
  } catch {
    return false
  }
}

/** A solution is stored as a value, which would overwrite a function of the same name, so a function is never stored. */
const canStore = (name: string, vars: Vars, store: boolean) =>
  store && funcOf(vars, name) === undefined && !isReservedTrigName(name)

function solve(lhs: string, rhs: string, offset: number, vars: Vars, store: boolean): Result {
  const [pl, pr] = [parseAt(lhs), parseAt(rhs, offset)]
  const [exactL, exactR] = [expand(pl, vars), expand(pr, vars)]
  const [l, r] = [exactL, exactR].map(lowerExactCalls)
  checkValues([pl, pr, l, r], vars)
  const names = namesOf(vars, [pl, pr])
  const inputTex = `${typeset(pl, names)} = ${typeset(pr, names)}`
  const free = unknowns(l, r)
  if (free.length > 1)
    throw fail(
      `Can't solve for several unknowns (${free.join(', ')})`,
      'Define all but one first, e.g. y = 2, then solve again.',
    )
  if (!free.length)
    return checkedEquation(
      [exactL, exactR],
      inputTex,
      exactVerdict([lhs, rhs], vars),
      exactTextsOf([lhs, rhs], vars),
    )
  refuseUnits('an equation', 'x = 3', [l, r])
  return solutionFor(l, r, free[0], inputTex, canStore(free[0], vars, store)).result
}

/** An equation with no unknown is true or false, as it stands: exactly when both sides are plain arithmetic. */
function checkedEquation(
  sides: readonly [MathNode, MathNode],
  inputTex: string,
  exact: boolean | undefined,
  exactTexts: readonly [string, string],
): Result {
  const ok = String(exact ?? equalSides(...sides, exactTexts))
  return { inputTex, kind: 'eq', numeric: '', symbolic: ok, symbolicTex: `\\text{${ok}}` }
}

/** A call to one of the exact functions by its built-in name. */
const callsExactFunction = (node: MathNode): boolean =>
  node.filter((n) => isFunctionNode(n) && isSymbolNode(n.fn) && EXACT_FUNCTIONS.includes(n.fn.name))
    .length > 0

/** A call of a name a user function of their own has taken from the exact functions: that call is not the built-in. */
const callsShadowedFunction = (node: MathNode, vars: Vars): boolean => {
  const shadowed = EXACT_FUNCTIONS.filter((name) => funcOf(vars, name) !== undefined)
  return (
    node.filter((n) => isFunctionNode(n) && isSymbolNode(n.fn) && shadowed.includes(n.fn.name))
      .length > 0
  )
}

/**
 * Equal by their typed digits when both sides are number literals in plain arithmetic; undefined otherwise. A call of
 * a name a user function has taken is not the built-in, so its sides keep the comparison of the user function's values.
 */
function exactVerdict([lhs, rhs]: readonly [string, string], vars: Vars): boolean | undefined {
  const sides: readonly [MathNode, MathNode] = [parseExactly(lhs), parseExactly(rhs)]
  if (sides.some((side) => callsShadowedFunction(side, vars))) return undefined
  return equalExactly(sides)
}

/** A side that names Infinity, after its variables and functions are put in, keeps the tolerant comparison, which is its answer. */
const namesInfinity = (text: string): boolean => /\bInfinity\b/.test(text)

/**
 * Both sides as exact text: variables and functions put in as typed, every literal kept at full precision, so a long
 * literal keeps the digits the double would round away.
 */
const exactTextsOf = (
  [lhs, rhs]: readonly [string, string],
  vars: Vars,
): readonly [string, string] => [
  str(expand(parseExactly(lhs), vars, parseExactly)),
  str(expand(parseExactly(rhs), vars, parseExactly)),
]

const isInfinite = (x: number) => x === Infinity || x === -Infinity

/** The infinite parts of one value, as a key; undefined when it has none, so NaN never matches. */
function infinityKey(value: unknown): string | undefined {
  if (isUnit(value)) return infinityKey(value.value)
  if (typeof value === 'number') return isInfinite(value) ? String(value) : undefined
  if (isComplex(value))
    return isInfinite(value.re) || isInfinite(value.im) ? `${value.re},${value.im}` : undefined
  return undefined
}

/**
 * Whether some entry the two values pair up, as math.js equal pairs them with broadcasting, is the same infinity on
 * both sides. Each infinity gets one id and every other entry its own, so only shared infinities can match.
 */
function sharesInfinity(left: unknown, right: unknown): boolean {
  const ids = new Map<string, number>()
  let fresh = 0
  const tag = (x: unknown): number => {
    const key = infinityKey(x)
    if (key === undefined) return -++fresh
    if (!ids.has(key)) ids.set(key, ids.size + 1)
    return ids.get(key) as number
  }
  const tagged = (value: unknown) =>
    isMatrix(value) ? value.map((x: unknown) => tag(x)) : tag(value)
  const same: unknown = equal(tagged(left), tagged(right))
  return (isMatrix(same) ? (same.toArray() as unknown[]).flat(Infinity) : [same]).some(Boolean)
}

/** A side that is a bare unit on its own counts as one of it, as it does inside a sum. */
const evaluateSide = (node: MathNode) =>
  evaluateWithUnits(countBareUnit(node, NO_BOUND) ?? node, NO_BOUND)

/** Units compare only with units of the same kind; a unit against a number has no answer, so it is refused. */
function equalSides(l: MathNode, r: MathNode, texts: readonly [string, string]) {
  const [left, right] = [evaluateSide(l), evaluateSide(r)]
  try {
    const same = equal(left, right)
    // Written differently, but both overflow to the same infinity: a double cannot tell them apart, so they are not compared.
    if (sharesInfinity(left, right) && !texts.some(namesInfinity) && texts[0] !== texts[1])
      throw fail(
        `Can't compare ${str(l)} with ${str(r)}: too large or infinite to compare`,
        'Both sides are too large for a number, so they overflow to the same value. Write them as smaller values.',
      )
    return same
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
    throw fail(
      `Can't compare ${str(l)} with ${str(r)}`,
      'Write both sides in the same unit, e.g. 5 km = 5000 @m.',
    )
  }
}

/** The roots of `l = r` for `v`, as one value or a set, with the roots themselves; a single root can be stored as v's value. */
function solutionFor(
  l: MathNode,
  r: MathNode,
  v: string,
  inputTex: string,
  store: boolean,
): { result: Result; roots: Expression[] } {
  const roots = rootsOf(l, r, v)
  if (!roots)
    throw fail(
      `Can't solve for ${v}`,
      `This equation can't be solved for ${v}. Try a simpler form, e.g. x^2 = 4 or 2x+1 = 7.`,
    )
  const shown = roots.map((root) => foldedExpression(roundedRoot(root)))
  // a parameter leaves some root's branch open, and a set must not mix the real and the principal one
  const write = shown.some((root) => root.unknowns.length) ? symbolicText : rootText
  const texts = shown.map((root) => write(root))
  const tex = shown.map((root, i) =>
    symbolicTexOf({ symbolic: texts[i], latex: conditionalLatex(root), numeric: '' }),
  )
  if (texts.length === 1)
    return {
      roots,
      result: {
        inputTex,
        kind: 'eq',
        numeric: '',
        // a single root can also be stored as the unknown's value, with every digit it has
        define:
          store && storable(l, r, v, roots[0])
            ? { name: v, expr: str(parse(write(roots[0]))) }
            : undefined,
        symbolic: `${v} = ${texts[0]}`,
        symbolicTex: `${v} = ${tex[0]}`,
      },
    }
  const values = texts.map((symbolic, i) => ({ symbolic, symbolicTex: tex[i] }))
  return { roots, result: setResult(v, inputTex, values) }
}

/** What a value of a solution set shows: its text, and its tex as it is typeset. */
type ValueText = Pick<Result, 'symbolic' | 'symbolicTex'>

// an atan2 whose argument has no brackets, so the one-argument call Compute Engine leaves unflagged; one with
// brackets inside, as in atan2(sin(y)), is not matched
const ONE_ARGUMENT_ATAN2 = /\batan2\([^,()]*\)/

/**
 * In degree mode a result's radian calls and callbacks are written _rad, so typed back they are read as radian, not
 * converted again; each one's head in the tex gets the rad subscript, as its text's call does. A name the input owns
 * keeps its text where it is owned, such as a parameter named sin passed as a callback. A result with an Error call (a
 * wrong number of arguments) or a one-argument atan2 keeps its text, since the rewrite would change the calls in it.
 */
function radianResult(result: Result, input: string, vars: Vars): Result {
  if (/\bError\(/.test(result.symbolic) || ONE_ARGUMENT_ATAN2.test(result.symbolic)) return result
  const owned = ownedNames(input, vars)
  const marks = radianCallMarks(result.symbolic, owned)
  const symbolic = radianCallsText(result.symbolic, owned)
  return { ...result, symbolic, symbolicTex: markRadianHeads(result.symbolicTex, marks) }
}

/** The solution set `name in {…}` of `values`, which reads back as the same text. */
function setResult(name: string, inputTex: string, values: readonly ValueText[]): Result {
  return {
    inputTex,
    kind: 'eq',
    numeric: '',
    symbolic: `${name} in {${values.map((value) => value.symbolic).join(', ')}}`,
    symbolicTex: `${name} \\in \\{ ${values.map((value) => value.symbolicTex).join(',\\ ')} \\}`,
  }
}

interface SetParts {
  name: string
  body: string
  /** where the body starts within the input, so error positions stay absolute */
  offset: number
}

const setPartsOf = (input: string): SetParts | null => {
  const code = maskComments(input)
  const match = SOLUTION_SET.exec(code)
  return match && { name: match[1], body: match[2], offset: code.indexOf('{') + 1 }
}

// a comma with no value on one side of it, as in {2,} or {,2}
const MISSING_VALUE = /(?:^\s*,)|(?:,\s*(?:,|$))/

/** The values between the braces, each with the position it starts at in the input. */
function valuesOf({ name, body, offset }: SetParts): { text: string; offset: number }[] {
  if (/[{}]/.test(body))
    throw fail(
      "A value can't have braces",
      `Write each value without braces, e.g. ${name} in {2, -2}.`,
    )
  if (!body.trim()) throw fail('Empty solution set', `List its values, e.g. ${name} in {2, -2}.`)
  if (MISSING_VALUE.test(body))
    throw fail(
      'A value is missing between commas',
      `Write a value between each pair of commas, e.g. ${name} in {2, -2}.`,
    )
  let from = 0
  return splitTopLevel(body, ',').map((text) => {
    const start = body.indexOf(text, from)
    from = start + text.length
    if (hasEquation(text))
      throw fail('A value can\'t contain "="', `List values only, e.g. ${name} in {2, -2}.`)
    return { text, offset: offset + start }
  })
}

/** A solution set's values typeset as typed, e.g. `x \in \{ 2,\ -2 \}`. */
function setTex(parts: SetParts, vars: Vars): string {
  const values = valuesOf(parts).map(({ text, offset }) => {
    const parsed = parseAt(text, offset)
    return typeset(parsed, namesOf(vars, [parsed]))
  })
  return `${parts.name} \\in \\{ ${values.join(',\\ ')} \\}`
}

/**
 * One value of a solution set, evaluated like a plain expression with its variables expanded. A matrix or
 * vector whose cells each read back as a scalar is shown cell by cell, so its text reads back as the solver wrote it.
 */
function shownValue({ text, offset }: { text: string; offset: number }, vars: Vars): ValueText {
  const parsed = parseAt(text, offset)
  const node = expand(parsed, vars)
  checkValues([parsed, node], vars)
  const cells = isArrayValue(node) ? shownArray(node, vars) : undefined
  if (cells) return cells
  return describe(node, typeset(parsed, namesOf(vars, [parsed])))
}

/** A variable's value is put in brackets, so a matrix held by one is still a matrix. */
const isArrayValue = (node: MathNode): boolean =>
  isParenthesisNode(node) ? isArrayValue(node.content) : isArrayNode(node)

/**
 * A matrix or vector with its rows and cells shown as the solver writes them, or undefined when a cell has no
 * scalar text that reads back: the whole value is then shown as it was before, so its error or form stays.
 */
function shownArray(node: MathNode, vars: Vars): ValueText | undefined {
  if (isParenthesisNode(node)) return shownArray(node.content, vars)
  if (!isArrayNode(node)) return shownCell(node, vars)
  const items = node.items.map((item) => shownArray(item, vars))
  if (!items.every(isShown)) return undefined
  return {
    symbolic: `[${items.map((item) => item.symbolic).join(', ')}]`,
    symbolicTex: `\\bigl\\lbrack${items.map((item) => item.symbolicTex).join(', ')}\\bigr\\rbrack`,
  }
}

const isShown = (value: ValueText | undefined): value is ValueText => value !== undefined

/** A cell shown as a scalar, when its text is a finite number, complex or unit that math.js reads back. */
function shownCell(node: MathNode, vars: Vars): ValueText | undefined {
  let shown: ValueText
  try {
    shown = describe(node, typeset(node, namesOf(vars, [node])))
  } catch {
    // describe refuses a cell that is not a scalar; the whole value's own path then shows it, or refuses it
    return undefined
  }
  return isFiniteValue(shown.symbolic) ? shown : undefined
}

/** Whether math.js reads `text` as a value that is finite: a pole or an indeterminate reads as neither. */
function isFiniteValue(text: string): boolean {
  const value = valueText(text)
  if (typeof value === 'number') return Number.isFinite(value)
  if (isComplex(value)) return Number.isFinite(value.re) && Number.isFinite(value.im)
  return isUnit(value)
}

/** The value math.js gives `text`, or undefined when math.js reads no value from it. */
function valueText(text: string): unknown {
  try {
    return evaluate(text)
  } catch {
    return undefined
  }
}

/** `name in {a, b}` read as typed: its values are evaluated, and nothing is stored. */
function solutionSetOf(parts: SetParts, vars: Vars): Result {
  const values = valuesOf(parts).map((piece) => shownValue(piece, vars))
  return setResult(parts.name, setTex(parts, vars), values)
}

const DRAWS = new Set(['random', 'randomInt', 'pickRandom'])
const ANS_TEXT_LIMIT = 200
// a digit run this long is not exact as a double, so Compute Engine's text is kept only without one
const LONG_DIGITS = /\d{16}/

/**
 * What `ans` stands for, as text that stays short and exact: Compute Engine's symbolic text only when
 * math.js reads it back to the same value, with no long digit run and within the limit; else the
 * expanded input while short; else math.js's value (a random draw is the value that was shown).
 * Unverified text is never stored: with neither, the marker '' stands in.
 */
function answerText(node: MathNode, result: Result): string {
  const { symbolic, numeric } = result
  if (!someNode(node, (n) => isFunctionNode(n) && DRAWS.has(n.fn.name))) {
    if (isVerifiedSymbolic(symbolic, node)) return symbolic
    const expanded = str(node)
    if (expanded.length <= ANS_TEXT_LIMIT) return expanded
  }
  return numeric && parses(numeric) ? numeric : ''
}

function isVerifiedSymbolic(symbolic: string, node: MathNode): boolean {
  return (
    symbolic.length <= ANS_TEXT_LIMIT && !LONG_DIGITS.test(symbolic) && readsBackAs(symbolic, node)
  )
}

// compared as text: Unit and Matrix values have no exact equality that math.js can check
function readsBackAs(text: string, node: MathNode): boolean {
  try {
    return String(evaluate(text)) === String(node.evaluate())
  } catch {
    return false // a free variable has no value to compare
  }
}

// a side with only a comment on it is empty, as one with nothing is
const isBlank = (side: string): boolean => !maskComments(side).trim()

/** One side for an expression, two for an equation or a definition; a stray `=` or an empty side is refused. */
function sidesOf(input: string): string[] {
  const sides = splitAtEquals(input)
  if (sides.length > 2) {
    const parts = splitTopLevel(input, ',')
    const perStatement = parts.length > 1 && parts.every((p) => splitAtEquals(p).length === 2)
    throw fail(
      'Only one "=" allowed',
      perStatement
        ? `Did you mean "${parts.join('; ')}"? Separate statements with ; or a new line.`
        : 'Separate statements with ; or a new line.',
    )
  }
  if (sides.length === 2 && (isBlank(sides[0]) || isBlank(sides[1])))
    throw fail('Nothing on one side of "="', 'Write something on both sides, e.g. x = 2+4.')
  return sides
}

/** math.js's diff of a list is finite differences, so a list argument keeps math.js's diff. */
function holdsList(text: string, vars: Vars): boolean {
  try {
    return someNode(expand(parse(text), vars), (n) => isArrayNode(n))
  } catch {
    return false // the command reports what is wrong with its argument
  }
}

/** `solve(x) = x^2 - 4` defines a function named solve, so its head is not a call. */
function isDefinitionHead(call: Call, input: string): boolean {
  const [equals] = equalsAt(input)
  if (equals === undefined || call.start > equals) return false
  const head = input.slice(0, equals).trim()
  return head === input.slice(call.start, call.end) && functionHead(head) !== undefined
}

/** A call the engine evaluates: not a user function of its name, not a definition's head, not diff of a list. */
function isCasCall(call: Call, input: string, vars: Vars): boolean {
  const [first] = call.args
  if (funcOf(vars, call.name) || isDefinitionHead(call, input)) return false
  return !(call.name === 'diff' && first !== undefined && holdsList(first.text, vars))
}

export const casCalls = (input: string, vars: Vars): Call[] =>
  findCalls(input).filter((call) => isCasCall(call, input, vars))

/** True when nothing but spaces, comments and strings-free code surround the call. */
const isWhole = (call: Call, input: string) => {
  const code = maskComments(input)
  return !code.slice(0, call.start).trim() && !code.slice(call.end).trim()
}

/** The CAS command an input is, or undefined; a command that is not the whole input is refused. */
function commandOf(input: string, vars: Vars): Call | undefined {
  const calls = casCalls(input, vars)
  const unclosed = calls.find((call) => !call.closed)
  if (unclosed)
    throw Object.assign(
      fail(
        `Missing ")" after ${unclosed.name}(`,
        `Close the bracket, e.g. ${COMMANDS[unclosed.name].example}.`,
      ),
      { pos: input.length },
    )
  const [only] = calls
  if (only === undefined) return undefined
  if (calls.length === 1 && isWhole(only, input)) return only
  const inner = calls.find((call) => !isWhole(call, input)) ?? only
  throw fail(
    `${inner.name} must stand alone`,
    `Write ${inner.name}(...) by itself, then use its result with ans.`,
  )
}

/** The CAS command an input calls, or undefined; the graph plots none of them. */
export function commandIn(input: string, vars: Vars): CommandName | undefined {
  return casCalls(input, vars).at(0)?.name
}

const DEFAULT_VARIABLE = 'x'

/** The parts of a command as typed: its expression (or left side) and what follows it. */
interface Written {
  readonly expr: MathNode
  readonly after: readonly MathNode[]
}

/** diff, integrate, limit, factor or expand, read and ready to evaluate in `variable`. */
interface Calculus {
  readonly name: 'diff' | 'expand' | 'factor' | 'integrate' | 'limit' | 'simplify'
  readonly variable: string
  readonly problem: Problem
  readonly inputTex: string
}

/** solve: an equation for `variable`, or only checked when there is no unknown to solve for. */
interface Equation {
  readonly name: 'solve'
  readonly variable: string | undefined
  readonly lhs: MathNode
  readonly rhs: MathNode
  /** The sides as math.js reads them, so fraction() stays exact when no unknown is left to solve. */
  readonly exactSides: readonly [MathNode, MathNode]
  /** The sides as typed, so an equation with no unknown is compared by the digits typed. */
  readonly sideTexts: readonly [string, string]
  readonly inputTex: string
}

type Plan = Calculus | Equation

const parseArgument = (arg: Argument) => parseAt(arg.text, arg.offset)

/** The typed text of each side of an equation argument; a lone expression stands for `expr = 0`. */
function sideTextsOf(arg: Argument): readonly [string, string] {
  const sides = sidesOf(arg.text)
  return sides.length === 1 ? [arg.text, '0'] : [sides[0], sides[1]]
}

/** `lhs = rhs`, or a lone expression, which stands for `expr = 0`. */
function equationOf(arg: Argument): Pick<Written, 'expr' | 'after'> {
  const sides = sidesOf(arg.text)
  if (sides.length === 1) return { expr: parseArgument(arg), after: [parseAt('0')] }
  const [lhs, rhs] = sides
  return { expr: parseAt(lhs, arg.offset), after: [parseAt(rhs, arg.offset + lhs.length + 1)] }
}

function writtenOf(name: CommandName, roles: Roles): Written {
  return name === 'solve'
    ? equationOf(roles.expr)
    : { expr: parseArgument(roles.expr), after: roles.after.map(parseArgument) }
}

/** math.js functions that call a user function passed to them, by the position of that function. */
const CALLBACK_POSITION: ReadonlyMap<string, number> = new Map([
  ['map', 1],
  ['filter', 1],
  ['sort', 1],
  ['forEach', 1],
  ['mapSlices', 2],
])

/** The arguments in a callback position: a user function there is called by math.js, not used as a value. */
function callbacksOf(node: MathNode): MathNode[] {
  const callbacks: MathNode[] = []
  node.traverse((n) => {
    if (!isFunctionNode(n)) return
    const position = CALLBACK_POSITION.get(n.fn.name)
    const arg = position === undefined ? undefined : n.args[position]
    if (arg !== undefined) callbacks.push(withoutParentheses(arg))
  })
  return callbacks
}

/** A unit or a constant with a value is a value, so a function of the same name does not take its place. */
const isValueName = (name: string) => isUnitName(name, NO_BOUND) || isConstantName(name)

/** The user functions named in `nodes` used as values: not a call's name, and not a node in `passed`. */
function functionValuesIn(
  nodes: readonly MathNode[],
  vars: Vars,
  passed: ReadonlySet<MathNode>,
): FunctionAssignmentNode[] {
  return nodes.flatMap((node) => {
    const found: FunctionAssignmentNode[] = []
    node.traverse((n, path) => {
      if (!isSymbolNode(n) || path === 'fn' || passed.has(n) || isValueName(n.name)) return
      const f = funcOf(vars, n.name)
      if (f) found.push(f)
    })
    return found
  })
}

/** A user function is not a value: a call uses it, and anything else is refused with the call `hint` writes. */
function checkNotFunctions(
  nodes: readonly MathNode[],
  vars: Vars,
  hint: (fn: FunctionAssignmentNode) => string,
  passed: ReadonlySet<MathNode> = new Set(),
) {
  const [fn] = functionValuesIn(nodes, vars, passed)
  if (fn !== undefined) throw fail(`${fn.name} is a function, not a value`, hint(fn))
}

/** The hint for a CAS command that is given a function as a value, e.g. solve(f(x)). */
const commandHint = (name: CommandName) => (fn: FunctionAssignmentNode) =>
  `Call it with an argument, e.g. ${name}(${fn.name}(x)).`

/** Refuses a function used as a value in a calculation, definition, equation or curve. */
export const checkValues = (nodes: readonly MathNode[], vars: Vars) =>
  checkNotFunctions(
    nodes,
    vars,
    (fn) => `Call it with an argument, e.g. ${headText(fn.name, fn.params)}.`,
    new Set(nodes.flatMap(callbacksOf)),
  )

/** A name with a number as its value, such as e, pi or i, is a constant and never an unknown. */
export function isConstantName(name: string): boolean {
  if (hasEngineValue(name)) return true
  try {
    const value: unknown = evaluate(name)
    return typeof value === 'number' || isComplex(value)
  } catch {
    return false
  }
}

/** The names a command could take for its variable: a bare letter is one, whatever unit it may be. */
function candidatesIn(nodes: readonly MathNode[]): string[] {
  const names = new Set<string>()
  for (const node of nodes)
    node.traverse((n, path) => {
      if (!isSymbolNode(n) || path === 'fn' || isConstantName(n.name)) return
      if (isUnitName(n.name, NO_BOUND)) return
      names.add(n.name)
    })
  return [...names]
}

function variableNamed(name: CommandName, arg: Argument, vars: Vars): string {
  const node = parseArgument(arg)
  if (!isSymbolNode(node))
    throw fail(
      'The variable must be a name',
      `Give a variable name, e.g. ${COMMANDS[name].example}.`,
    )
  if (isUnitName(node.name, NO_BOUND))
    throw fail(
      `${node.name} is a unit, not a variable`,
      `Name a variable, e.g. ${COMMANDS[name].example}.`,
    )
  if (funcOf(vars, node.name))
    throw fail(
      `${node.name} is a function, not a variable`,
      `Name a variable, e.g. ${COMMANDS[name].example}.`,
    )
  if (isConstantName(node.name))
    throw fail(
      `${node.name} is a constant, not a variable`,
      `Name a variable, e.g. ${COMMANDS[name].example}.`,
    )
  return node.name
}

/** solve with x defined: the one other written name that is still undefined is the unknown. */
function unknownBesideX(written: readonly string[], vars: Vars): string | undefined {
  if (!Object.hasOwn(vars, DEFAULT_VARIABLE)) return undefined
  const undefinedNames = written.filter(
    (name) => name !== DEFAULT_VARIABLE && !Object.hasOwn(vars, name),
  )
  return undefinedNames.length === 1 ? undefinedNames[0] : undefined
}

/** factor, expand and simplify need no variable: their names stay free, so several are no trouble. */
const isFreeForm = (name: CommandName): name is 'expand' | 'factor' | 'simplify' =>
  name === 'expand' || name === 'factor' || name === 'simplify'

/** The only candidate for the variable, judged after expansion, else as written; undefined when there is none. */
function variableFor(
  name: CommandName,
  nodes: readonly MathNode[],
  vars: Vars,
): string | undefined {
  const written = candidatesIn(nodes)
  const beside = name === 'solve' ? unknownBesideX(written, vars) : undefined
  if (beside !== undefined) return beside
  // written as x, it is the variable even when x has a value: expanding it would pick another name
  if (written.includes(DEFAULT_VARIABLE)) return DEFAULT_VARIABLE
  const expanded = candidatesIn(nodes.map((node) => expand(node, vars)))
  // factor and expand see a defined name as its value, so only the names still unknown can be the variable
  const candidates = expanded.length || isFreeForm(name) ? expanded : candidatesIn(nodes)
  if (candidates.length > 1 && !isFreeForm(name))
    throw fail(
      `Can't tell which variable to use (${candidates.join(', ')})`,
      `Name the variable, e.g. ${COMMANDS[name].example}.`,
    )
  return candidates[0]
}

/** `vars` without `name`, so the variable a command works in stays free. */
const withoutName = (vars: Vars, name: string | undefined): Vars =>
  Object.fromEntries(Object.entries(vars).filter(([key]) => key !== name))

/** An equation is over numbers and expressions: a list or text, or a function math.js lacks, is refused. */
const holdsListOrText = (nodes: readonly MathNode[]) =>
  nodes.some((node) =>
    someNode(node, (n) => isArrayNode(n) || (isConstantNode(n) && typeof n.value === 'string')),
  )

/** A list or text is refused for every rewrite, with an example of the command. */
function checkNoListOrText(name: CommandName, expr: MathNode) {
  if (holdsListOrText([expr]))
    throw fail(
      `Can't ${name} a list or text`,
      `Give an expression, e.g. ${COMMANDS[name].example}.`,
    )
}

/** factor and expand work on one expression with a variable: a number alone is refused with an example. */
function checkRewritable(name: CommandName, expr: MathNode) {
  checkNoListOrText(name, expr)
  if (candidatesIn([expr]).length === 0)
    throw fail(
      `${name} needs a variable`,
      `Write an expression with a variable, e.g. ${COMMANDS[name].example}.`,
    )
}

function checkSolvable(nodes: readonly MathNode[]) {
  if (holdsListOrText(nodes))
    throw fail(
      "Can't solve an equation with a list or text",
      'Compare numbers or expressions, e.g. solve(x^2 = 4).',
    )
  for (const node of nodes) {
    const name = unknownHead(toMathJson(node, NO_BOUND))
    if (name !== undefined)
      throw fail(
        `${name} is not a function`,
        'Use a function math.js knows, e.g. sin(x), exp(x) or ln(x).',
      )
  }
}

/**
 * A unit name left in the expression, such as @m or cm, is refused where the unknown is a bare letter:
 * in a command or an equation. The example shows what to write instead.
 */
function refuseUnits(context: string, example: string, nodes: readonly MathNode[]) {
  for (const node of nodes)
    node.traverse((n, path) => {
      if (isSymbolNode(n) && path !== 'fn' && isUnitName(n.name, NO_BOUND))
        throw fail(`Units can't be used in ${context}`, `Remove ${n.name}, e.g. ${example}.`)
    })
}

function checkUnits(name: CommandName, nodes: readonly MathNode[]) {
  refuseUnits(name, COMMANDS[name].example, nodes)
}

// a parenthesis around the whole body adds nothing the typesetting does not already show
const withoutParentheses = (node: MathNode): MathNode =>
  isParenthesisNode(node) ? withoutParentheses(node.content) : node

const isSum = (node: MathNode) =>
  isOperatorNode(node) && (node.fn === 'add' || node.fn === 'subtract')

// a sum under \int or \lim is bracketed once, so that its terms all read as inside the operator
function bodyTex(node: MathNode, names: Names): string {
  const inner = withoutParentheses(node)
  return isSum(inner) ? `\\left(${typeset(inner, names)}\\right)` : typeset(node, names)
}

function typesetCalculus(
  name: Calculus['name'],
  variable: string,
  written: Written,
  names: Names,
): string {
  const [first, second] = written.after
  switch (name) {
    case 'diff':
      return `\\frac{\\mathrm{d}}{\\mathrm{d}${variable}}\\left(${typeset(withoutParentheses(written.expr), names)}\\right)`
    case 'factor':
    case 'expand':
    case 'simplify':
      return `\\operatorname{${name}}\\left(${typeset(withoutParentheses(written.expr), names)}\\right)`
    case 'integrate':
      return written.after.length === 2
        ? `\\int_{${typeset(first, names)}}^{${typeset(second, names)}} ${bodyTex(written.expr, names)}\\,\\mathrm{d}${variable}`
        : `\\int ${bodyTex(written.expr, names)}\\,\\mathrm{d}${variable}`
    case 'limit':
      return `\\lim_{${variable} \\to ${typeset(first, names)}} ${bodyTex(written.expr, names)}`
  }
}

function calculusPlan(
  name: Calculus['name'],
  written: Written,
  variable: string,
  vars: Vars,
): Calculus {
  reserveAns(variable)
  const scope = withoutName(vars, variable)
  const expr = lowerExactCalls(expand(written.expr, scope))
  const [first, second] = written.after.map((node) => lowerExactCalls(expand(node, scope)))
  const after = [first, second].filter((node) => node !== undefined)
  checkNotFunctions([expr, ...after], scope, commandHint(name))
  checkUnits(name, [expr, ...after])
  if (name === 'simplify') checkNoListOrText(name, expr)
  if (name === 'expand' || name === 'factor') checkRewritable(name, expr)
  const parameters = candidatesIn([expr, ...after]).filter((n) => n !== variable)
  const problem: Problem = {
    variable,
    expr,
    parameters,
    bounds: after.length === 2 ? [first, second] : undefined,
    point: name === 'limit' ? first : undefined,
  }
  const inputTex = typesetCalculus(
    name,
    variable,
    written,
    namesOf(vars, [expr, ...after], variable),
  )
  return { name, variable, problem, inputTex }
}

function equationPlan(
  written: Written,
  {
    variable,
    vars,
    sideTexts,
  }: { variable: string | undefined; vars: Vars; sideTexts: readonly [string, string] },
): Equation {
  if (variable !== undefined) reserveAns(variable)
  const scope = withoutName(vars, variable)
  const [rhs] = written.after
  const exactLhs = expand(written.expr, scope)
  const exactRhs = expand(rhs, scope)
  const [lhs, rightSide] = [exactLhs, exactRhs].map(lowerExactCalls)
  checkNotFunctions([lhs, rightSide], scope, commandHint('solve'))
  checkUnits('solve', [lhs, rightSide])
  checkSolvable([lhs, rightSide])
  const names = namesOf(vars, [lhs, rightSide], variable)
  return {
    name: 'solve',
    variable,
    lhs,
    rhs: rightSide,
    exactSides: [exactLhs, exactRhs],
    sideTexts,
    inputTex: `${typeset(written.expr, names)} = ${typeset(rhs, names)}`,
  }
}

/** A command read as far as it can be without evaluating it: its variable chosen and its parts expanded. */
function planOf(call: Call, vars: Vars): Plan {
  const roles = rolesOf(call)
  if (!roles)
    throw fail(`Wrong number of arguments for ${call.name}`, `Use ${COMMANDS[call.name].usage}`)
  if (call.args.some((arg) => !arg.text))
    throw fail(`Missing argument in ${call.name}`, `Use ${COMMANDS[call.name].usage}`)
  const written = writtenOf(call.name, roles)
  checkNotFunctions([written.expr, ...written.after], vars, commandHint(call.name))
  const variable = roles.variable
    ? variableNamed(call.name, roles.variable, vars)
    : variableFor(
        call.name,
        call.name === 'solve' ? [written.expr, ...written.after] : [written.expr],
        vars,
      )
  if (call.name === 'solve')
    return equationPlan(written, { variable, vars, sideTexts: sideTextsOf(roles.expr) })
  return calculusPlan(call.name, written, variable ?? DEFAULT_VARIABLE, vars)
}

const UNSOLVED: Readonly<Record<Calculus['name'], { message: string; hint: string }>> = {
  diff: {
    message: "Can't find the derivative",
    hint: 'Try a simpler form, e.g. diff(x^2) or diff(sin(x)*x).',
  },
  factor: {
    message: "Can't factor this",
    hint: 'Try a simpler form, e.g. factor(x^2-1) or factor(a*x+a*y).',
  },
  expand: {
    message: "Can't expand this",
    hint: 'Try a smaller power, e.g. expand((x+1)^3).',
  },
  simplify: {
    message: "Can't simplify this",
    hint: 'Try a simpler form, e.g. simplify(x+x) or simplify(2+3).',
  },
  integrate: {
    message: "Can't find the integral",
    hint: 'Try a simpler form, e.g. integrate(x^2, x) or integrate(x^2, x, 0, 1).',
  },
  limit: {
    message: "Can't find the limit",
    hint: 'Try a simpler form, e.g. limit(sin(x)/x, x, 0).',
  },
}

function evaluateCalculus(plan: Calculus): Exact | undefined {
  switch (plan.name) {
    case 'diff':
      return differentiate(plan.problem)
    case 'factor':
      return factorize(plan.problem)
    case 'expand':
      return expandAll(plan.problem)
    case 'simplify':
      // a number-only call beside a name is refused as it is alone; a complex power has a principal value that
      // Compute Engine does not give
      refuseNumberCalls(plan.problem.expr)
      return someNode(plan.problem.expr, (n) => isComplexPower(n))
        ? undefined
        : simplifyAll(plan.problem)
    case 'integrate':
      return integrate(plan.problem)
    case 'limit':
      return limit(plan.problem)
  }
}

// Compute Engine writes x^(3/2) as \sqrt{x}^{3}: a root to a power, which reads as something else
const ROOT_START = /\\sqrt(?:\[[^\]]*\])?\{/g

/** Index just past the brace that closes the one at `open`, or -1 when it never closes. */
function closeOf(tex: string, open: number): number {
  let depth = 0
  for (let at = open; at < tex.length; at++) {
    if (tex[at] === '{') depth++
    else if (tex[at] === '}' && --depth === 0) return at + 1
  }
  return -1
}

const hasRootPower = (tex: string) =>
  [...tex.matchAll(ROOT_START)].some(
    ({ index, 0: start }) => tex[closeOf(tex, index + start.length - 1)] === '^',
  )

// Compute Engine glues a name into one word, and puts a name's suffix under an accent; these names it writes whole
const KNOWN_NAMES: ReadonlySet<string> = new Set([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sinh',
  'cosh',
  'tanh',
  'ln',
  'log',
  'exp',
  'sqrt',
  'sgn',
  'abs',
  'Erf',
  'pi',
  'Infinity',
  'ComplexInfinity',
  'Indeterminate',
  'NaN',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'zeta',
  'eta',
  'theta',
  'iota',
  'kappa',
  'lambda',
  'mu',
  'nu',
  'xi',
  'rho',
  'sigma',
  'tau',
  'upsilon',
  'phi',
  'chi',
  'psi',
  'omega',
])

const NAME_OR_NUMBER = /\d+(?:\.\d+)?(?:e[+-]?\d+)?|[A-Za-z_][A-Za-z0-9_]*/g

// the base of a name is what Compute Engine would glue: x_max has the base x, and theta_1 the base theta
const baseOf = (name: string): string => name.split('_')[0]

// a name whose base is several letters that are not a known name, as in speed or x1, is glued by Compute Engine
const hasUnreadableName = (text: string): boolean =>
  [...text.matchAll(NAME_OR_NUMBER)]
    .map(([token]) => token)
    .filter((token) => /^[A-Za-z_]/.test(token))
    .some((token) => baseOf(token).length > 1 && !KNOWN_NAMES.has(baseOf(token)))

// the base of a power, so x^2 counts as the name x in a product
const powerBase = (node: MathNode): MathNode =>
  isOperatorNode(node) && node.fn === 'pow' ? node.args[0] : node

// a name Compute Engine could glue: a symbol, or a call of a name math.js does not know, as b in b(c+d)
const isUnknownName = (node: MathNode): boolean =>
  (isSymbolNode(node) && !isConstant(node.name)) ||
  (isFunctionNode(node) && !isConstant(node.fn.name))

// the names a product multiplies, a chain such as 2 a b (2a * b) flattened; a bracketed factor is looked into
const productNames = (node: MathNode): MathNode[] => {
  if (!isOperatorNode(node) || node.fn !== 'multiply') return []
  return node.args.flatMap((arg) => {
    const factor = withoutParentheses(powerBase(arg))
    return isUnknownName(factor) ? [factor] : productNames(factor)
  })
}

// Compute Engine's latex writes two names side by side as one word, as in xy, so they are typeset from the text
const hasNameProduct = (text: string): boolean => {
  const parsed = parsedOrUndefined(text)
  return parsed !== undefined && someNode(parsed, (n) => productNames(n).length > 1)
}

// Compute Engine's own latex is kept unless it glues names, writes \times or a root to a power, or fails KaTeX
// Compute Engine writes a base-10 log of one argument as a plain \log, so that latex drops its base
const needsTextTex = (exact: Exact): boolean =>
  !parsesTex(exact.latex) ||
  exact.latex.includes('\\times') ||
  exact.latex.includes('\\log(') ||
  hasRootPower(exact.latex) ||
  hasNameProduct(exact.symbolic) ||
  hasUnreadableName(exact.symbolic)

const NO_NAMES: Names = new Set()

/**
 * A result's LaTeX: Compute Engine's own unless it is glued or unreadable; else the text typeset as math.js
 * writes it, with every name the text leaves free in italic. Text that Compute Engine could not write stays.
 */
const symbolicTexOf = (exact: Exact, names: Names = NO_NAMES): string => {
  if (!needsTextTex(exact)) return exact.latex
  const parsed = exact.symbolic.includes('Error(') ? undefined : parsedOrUndefined(exact.symbolic)
  return parsed === undefined
    ? exact.latex
    : typeset(parsed, new Set([...names, ...unknowns(parsed)]))
}

/** A command's exact text as `ans` while math.js can evaluate it and it is short; else the marker. */
const commandAns = (symbolic: string) =>
  symbolic.length <= ANS_TEXT_LIMIT && isEvaluable(symbolic) ? symbolic : ''

/** The variable every plot is drawn in: a curve of a command is rewritten to it. */
const PLOT_VARIABLE = 'x'
/** As typed: `2 * x` rather than `2 x`, with only the brackets the expression needs. */
const PLOT_TEXT = { parenthesis: 'auto', implicit: 'show' } as const

/** A constant with a number for its value is that number, so a name defined later cannot change the curve. */
function frozenName(name: string): MathNode {
  const value: unknown = isConstant(name) ? evaluate(name) : undefined
  return typeof value === 'number' ? new ConstantNode(value) : new SymbolNode(name)
}

/**
 * `node` with `variable` renamed to x and its constants frozen, as math.js text; undefined when x already
 * names something else there, or another name is left. A lone name is bracketed, so math.js reads it as a value.
 */
function curveOf(node: MathNode, variable: string): string | undefined {
  if (variable !== PLOT_VARIABLE && unknowns(node).includes(PLOT_VARIABLE)) return undefined
  const renamed = subtractNegatives(node).transform((n, path) => {
    if (!isSymbolNode(n) || path === 'fn') return n
    return n.name === variable ? new SymbolNode(PLOT_VARIABLE) : frozenName(n.name)
  })
  const otherNames = someNode(
    renamed,
    (n, path) => isSymbolNode(n) && path !== 'fn' && n.name !== PLOT_VARIABLE,
  )
  if (otherNames) return undefined
  const text = renamed.toString(PLOT_TEXT)
  return isSymbolNode(withoutParentheses(renamed)) ? `(${text})` : text
}

/** `a + -b` is written `a - b`: the same value, as a sum of a negative term reads. */
const subtractNegatives = (node: MathNode): MathNode =>
  node.transform((n) => {
    if (!isOperatorNode(n) || n.fn !== 'add') return n
    const [left, right] = n.args
    return isOperatorNode(right) && right.fn === 'unaryMinus'
      ? new OperatorNode('-', 'subtract', [left, right.args[0]])
      : n
  })

function parsedOrUndefined(text: string): MathNode | undefined {
  try {
    return parse(text)
  } catch {
    return undefined
  }
}

/**
 * The expression is plotted, and a diff's derivative or an indefinite integral's antiderivative beside it
 * when that can be drawn too; no expression that can be drawn means no plot.
 */
function calculusCurves(plan: Calculus, exact: Exact): string[] {
  const expression = curveOf(plan.problem.expr, plan.variable)
  if (expression === undefined) return []
  const indefinite = plan.problem.bounds === undefined
  const gives = plan.name === 'diff' || (plan.name === 'integrate' && indefinite)
  const written = gives ? parsedOrUndefined(exact.symbolic) : undefined
  const other = written === undefined ? undefined : curveOf(written, plan.variable)
  return other === undefined ? [expression] : [expression, other]
}

const isZero = (node: MathNode) => {
  const bare = withoutParentheses(node)
  return isConstantNode(bare) && bare.value === 0
}

/** Both sides of an equation, or only the left when the right side is 0; a side that cannot be drawn means no plot. */
function equationCurves(plan: Equation): string[] {
  const variable = plan.variable ?? PLOT_VARIABLE
  const sides = isZero(plan.rhs) ? [plan.lhs] : [plan.lhs, plan.rhs]
  const curves = sides.map((side) => curveOf(side, variable))
  return curves.every((curve): curve is string => curve !== undefined) ? curves : []
}

/** What the graph shows of a plot: the shade of an integral, or the roots of a solve. */
type Shown = Pick<Entry, 'area' | 'roots'>

/** A result with the curves it plots and what the graph shows of them, when it plots any. */
const withPlot = (result: Result, plot: string[], shown: Shown): Result =>
  plot.length ? { ...result, plot, ...shown } : result

/** The interval a definite integral covers, when both its bounds are numbers; an indefinite one covers none. */
function shadeOf(plan: Calculus): Shown {
  const [lower, upper] = plan.problem.bounds ?? []
  if (!lower || !upper) return {}
  const [from, to] = [numericBound(lower), numericBound(upper)]
  return from === undefined || to === undefined
    ? {}
    : { area: { from: String(from), to: String(to) } }
}

/** The roots that are real numbers, as numbers; a root with a name in it, or a complex one, has none to show. */
function rootsShown(roots: readonly Expression[]): Shown {
  const real = roots.flatMap((root) => {
    if (root.unknowns.length) return []
    const value = numericValueOf(root)
    return typeof value === 'number' && Number.isFinite(value) ? [value] : []
  })
  return real.length ? { roots: real } : {}
}

function runCommand(call: Call, vars: Vars, storeSolutions: boolean): Result {
  const plain = plainSimplifyOf(call, vars)
  if (plain) return plain
  const plan = planOf(call, vars)
  if (plan.name === 'solve') {
    if (plan.variable === undefined)
      return checkedEquation(
        plan.exactSides,
        plan.inputTex,
        exactVerdict(plan.sideTexts, vars),
        exactTextsOf(plan.sideTexts, vars),
      )
    const store = canStore(plan.variable, vars, storeSolutions)
    const { result, roots } = solutionFor(plan.lhs, plan.rhs, plan.variable, plan.inputTex, store)
    return withPlot(result, equationCurves(plan), rootsShown(roots))
  }
  const exact = evaluateCalculus(plan)
  if (!exact) throw fail(UNSOLVED[plan.name].message, UNSOLVED[plan.name].hint)
  const result: Result = {
    inputTex: plan.inputTex,
    kind: 'expr',
    numeric: exact.numeric,
    symbolic: exact.symbolic,
    symbolicTex: symbolicTexOf(exact, namesOf(vars, [], plan.variable)),
    ans: commandAns(exact.symbolic),
  }
  return withPlot(result, calculusCurves(plan, exact), shadeOf(plan))
}

/** simplify of an input with no name in it, parsed and expanded; undefined for any other call or a name in it. */
function plainSimplifyInput(
  call: Call,
  vars: Vars,
): { parsed: MathNode; node: MathNode } | undefined {
  const [arg] = call.args
  if (call.name !== 'simplify' || call.args.length !== 1) return undefined
  const parsed = parseAt(arg.text, arg.offset)
  const node = expand(parsed, vars)
  return unknowns(node).length > 0 ? undefined : { parsed, node }
}

const simplifyTex = (parsed: MathNode, vars: Vars): string =>
  `\\operatorname{simplify}\\left(${typeset(withoutParentheses(parsed), namesOf(vars, [parsed]))}\\right)`

/**
 * simplify of an input with no name in it is its plain result, the one calculate gives it as typed: Compute Engine
 * would only restate a number, and math.js alone reads a complex power, a fraction or a unit call. Undefined when
 * the input has a name, which simplify then rewrites.
 */
function plainSimplifyOf(call: Call, vars: Vars): Result | undefined {
  const plain = plainSimplifyInput(call, vars)
  if (!plain) return undefined
  const { parsed, node } = plain
  checkValues([parsed, node], vars)
  const result = describe(node, typeset(parsed, namesOf(vars, [parsed])))
  return exactResult(
    call.args[0].text,
    {
      ...result,
      inputTex: simplifyTex(parsed, vars),
      kind: 'expr',
      ans: answerText(node, result),
    },
    vars,
  )
}

/**
 * The exact value of `text`, when the whole text is plain rational arithmetic on number literals, and whether a literal
 * or a step in it passed 2^53. A name, a function other than the exact ones, or a call of a name a user function has
 * taken from them has none.
 */
function exactValueTextOf(text: string, vars: Vars) {
  const parsed = parseExactly(text)
  if (callsShadowedFunction(parsed, vars)) return undefined
  return exactValueOf(parsed)
}

/** An exponent the typed text has of its own, as in 6.022e23. */
const TYPED_EXPONENT = /\de[-+]?\d/i

/**
 * Whether master wrote a whole value as the double it rounds to, such as -1e+30 for -10^30. The text reads back as the
 * value, so it looks exact, but its digits are not shown; a typed exponent is the user's own form and is kept.
 */
const isRoundedDouble = (text: string, symbolic: string, value: Fraction): boolean =>
  BigInt(value.d) === 1n &&
  symbolic.includes('e') &&
  !TYPED_EXPONENT.test(text) &&
  symbolic === String(value.valueOf())

/** The exact value a text reads as, when it is plain rational arithmetic; undefined for empty or other text. */
const exactOfText = (text: string): Fraction | undefined =>
  text === '' ? undefined : exactValueOf(parseExactly(text))?.value

/** One unit in the last digit a number text writes: 10^-20 for 9.81953203281595912612, 10^9 for 1.42857142857142857143e+29. */
function lastDigitUnit(symbolic: string): Fraction {
  const [mantissa, exponent = '0'] = symbolic.split('e')
  const places = (mantissa.split('.')[1] ?? '').length
  const power = Number(exponent) - places
  const scale = fraction((10n ** BigInt(Math.abs(power))).toString())
  return power >= 0 ? scale : fraction(1).div(scale)
}

/**
 * Whether master's symbolic is the exact value. It must read as that value exactly, unless it is a decimal that does
 * not end, which may be master's approximation to within one unit of the last digit it writes. A call, such as an
 * unevaluated gcd, and a double-rounded text are never the value as written.
 */
function keepsSymbolic(text: string, symbolic: string, value: Fraction): boolean {
  if (symbolic === '' || isRoundedDouble(text, symbolic, value)) return false
  if (callsExactFunction(parseExactly(symbolic))) return false
  const shown = exactOfText(symbolic)
  if (shown === undefined) return false
  if (terminatesAsDecimal(value) || !/[.e]/.test(symbolic)) return shown.equals(value)
  return NUMBER_TEXT.test(symbolic) && shown.sub(value).abs().compare(lastDigitUnit(symbolic)) <= 0
}

/** A call of a whole-number function, or the mod operator, anywhere in a parsed text. */
const usesIntegerFunction = (node: MathNode): boolean =>
  node.filter((n) => {
    const name =
      isFunctionNode(n) && isSymbolNode(n.fn) ? n.fn.name : isOperatorNode(n) ? n.fn : undefined
    return name !== undefined && INTEGER_FUNCTIONS.has(name)
  }).length > 0

/** The digits a double holds the whole range of: a number this long or longer reads as Infinity. */
const DOUBLE_DIGITS = 308

/**
 * The quotient to about 20 significant digits, as a decimal with an exponent. It is for a value whose numerator or
 * denominator is past the double range, which would read back as Infinity / Infinity; the decimal reads as a number.
 */
function significantDecimalText(value: Fraction): string {
  const sign = value.s < 0 ? '-' : ''
  const numerator = BigInt(value.n)
  const denominator = BigInt(value.d)
  const shift = 20 - (numerator.toString().length - denominator.toString().length)
  const scaled =
    shift >= 0
      ? (numerator * 10n ** BigInt(shift)) / denominator
      : numerator / (denominator * 10n ** BigInt(-shift))
  const digits = scaled.toString()
  const mantissa = digits.length === 1 ? digits : `${digits[0]}.${digits.slice(1)}`
  return `${sign}${mantissa}e${digits.length - 1 - shift}`
}

/**
 * The text ans and a definition hold for an exact value: its digits when it is whole, and n/d when it is not. Unless
 * `unbounded`, the numerator and denominator must be within 2^53 for the text to read back as the value; undefined
 * otherwise. Past the double range the quotient is a decimal instead. A whole-number function's result is unbounded,
 * since its digits read back exactly at any size.
 */
function storedTextOf(value: Fraction, unbounded: boolean): string | undefined {
  const limit = 2n ** 53n
  const numerator = BigInt(value.n)
  const denominator = BigInt(value.d)
  if (numerator.toString().length > DOUBLE_DIGITS || denominator.toString().length > DOUBLE_DIGITS)
    return significantDecimalText(value)
  if (!unbounded && (numerator > limit || denominator > limit)) return undefined
  const sign = value.s < 0 ? '-' : ''
  return denominator === 1n ? `${sign}${numerator}` : `${sign}${numerator}/${denominator}`
}

/** ans and a definition take the stored text of the exact value; a value with none keeps master's text. */
function withStoredDigits(result: Result, value: Fraction, unbounded: boolean): Result {
  const stored = storedTextOf(value, unbounded)
  if (stored === undefined) return result
  return {
    ...result,
    ...(result.ans === undefined ? {} : { ans: stored }),
    ...(result.define === undefined ? {} : { define: { ...result.define, expr: stored } }),
  }
}

/** `result` with its numeric the exact value, unless master's numeric already reads back as that value. */
function withExactNumeric(result: Result, value: Fraction): Result {
  return exactOfText(result.numeric)?.equals(value) === true
    ? result
    : { ...result, numeric: exactNumericText(value) }
}

/** Whether two texts read back as the same exact value; a text with none is never the same. */
function sameExactValue(first: string, second: string): boolean {
  const firstValue = exactOfText(first)
  const secondValue = exactOfText(second)
  return firstValue !== undefined && secondValue !== undefined && firstValue.equals(secondValue)
}

/**
 * A numeric text written as a decimal that is rounded, as a double is: a whole number, a fraction or a repeating decimal
 * is shown as master shows it, and so is left alone.
 */
const ROUNDED_DECIMAL = /^-?\d+\.\d+(e[-+]\d+)?$/

/**
 * `result` with its numeric the exact value rounded as numbers are, when master's numeric is a rounded decimal that
 * does not read back as that rounding. A double quotient can round twice, so its digits can differ from the exact
 * value's in the last place.
 */
function withRoundedNumeric(result: Result, value: Fraction): Result {
  if (!ROUNDED_DECIMAL.test(result.numeric)) return result
  const rounded = exactNumericText(value)
  return sameExactValue(result.numeric, rounded) ? result : { ...result, numeric: rounded }
}

/**
 * `result` with the exact value of `text` where it has one. Without a literal or step past 2^53, only the numeric
 * changes; past it, master's symbolic is kept only where it reads as that value (see keepsSymbolic), otherwise the
 * symbolic and its TeX show the exact value, as n/d when it does not end. ans and a definition take its stored text
 * (see withStoredDigits).
 */
function exactResult(text: string, result: Result, vars: Vars): Result {
  const exact = exactValueTextOf(text, vars)
  if (exact === undefined) return result
  if (!exact.wide) return withRoundedNumeric(result, exact.value)
  const value = exact.value
  const shown = keepsSymbolic(text, result.symbolic, value)
    ? result
    : { ...result, symbolic: exactSymbolicText(value), symbolicTex: exactTex(value) }
  const unbounded = usesIntegerFunction(parseExactly(text))
  return withStoredDigits(withExactNumeric(shown, value), value, unbounded)
}

function dispatch(input: string, vars: Vars, storeSolutions: boolean): Result {
  const command = commandOf(input, vars)
  if (command) return runCommand(command, vars, storeSolutions)
  const set = setPartsOf(input)
  if (set) return solutionSetOf(set, vars)
  const sides = sidesOf(input)
  if (sides.length === 1) {
    const parsed = parseAt(input)
    const node = expand(parsed, vars)
    // a bare function name is shown as its source, the one way a function is read on its own
    const shown = isFunctionName(parsed, vars)
    if (!shown) checkValues([parsed, node], vars)
    const result = describe(node, typeset(parsed, namesOf(vars, [parsed])))
    const hint = hintOf(parsed, node)
    return exactResult(
      input,
      {
        ...result,
        kind: 'expr',
        // a function has no value, so it leaves ans as the last result had it
        ans: shown ? undefined : answerText(node, result),
        ...(hint === undefined ? {} : { hint }),
      },
      vars,
    )
  }
  const [lhs, rhs] = sides
  const offset = lhs.length + 1 // position of rhs within the input
  const fn = functionHead(lhs)
  if (fn) return defineFunction(fn.name, fn.params, rhs, offset, vars)
  return NAME.test(lhs)
    ? exactResult(rhs, define(lhs.trim(), rhs, offset, vars), vars)
    : solve(lhs, rhs, offset, vars, storeSolutions)
}

/**
 * The tex calculate shows for `input` as its entry's input, without evaluating or solving it: a
 * preview typesets an equation or a definition this way. Throws the syntax errors calculate would.
 */
export function typesetInput(input: string, vars: Vars = {}, angle: Angle = 'rad'): string {
  const typed = readAs(readOperators(input), vars, angle)
  try {
    return typesetParts(typed.text, vars)
  } catch (e) {
    throw explained(withPos(e, typed.inputPos))
  }
}

/** A command's typeset input; simplify of a number-only input is typeset as the plain result is read, units included. */
function commandTex(command: Call, vars: Vars): string {
  const plain = plainSimplifyInput(command, vars)
  return plain ? simplifyTex(plain.parsed, vars) : planOf(command, vars).inputTex
}

function typesetParts(input: string, vars: Vars): string {
  const command = commandOf(input, vars)
  if (command) return commandTex(command, vars)
  const set = setPartsOf(input)
  if (set) return setTex(set, vars)
  const sides = sidesOf(input)
  if (sides.length === 1) {
    const parsed = parseAt(input)
    return typeset(parsed, namesOf(vars, [parsed]))
  }
  const [lhs, rhs] = sides
  const fn = functionHead(lhs)
  const right = parseAt(rhs, lhs.length + 1)
  if (fn)
    return `${headText(fn.name, fn.params)} = ${typeset(right, namesOf(vars, [right], ...fn.params))}`
  if (NAME.test(lhs)) return `${lhs.trim()} = ${typeset(right, namesOf(vars, [right]))}`
  const left = parseAt(lhs)
  const names = namesOf(vars, [left, right])
  return `${typeset(left, names)} = ${typeset(right, names)}`
}

/**
 * One input line, one rule for "=": a plain name on the left defines it,
 * anything else is an equation (checked if closed, solved if it has one unknown).
 * Syntax errors carry `pos`, the 0-based index in `input` where parsing failed.
 */
export function calculate(
  raw: string,
  vars: Vars,
  storeSolutions = false,
  angle: Angle = 'rad',
): Result {
  const input = readOperators(raw)
  if (!maskComments(input).trim())
    throw fail('Nothing to calculate', 'Type an expression, e.g. 2+3.')
  reserveTrigNames(input)
  // a scope per input: a name typed as a function here must not stay one for the next input
  const typed = readAs(input, vars, angle)
  ce.pushScope()
  try {
    const result = dispatch(typed.text, vars, storeSolutions)
    return angle === 'deg' ? radianResult(result, input, vars) : result
  } catch (e) {
    if (e instanceof ReservedNameError)
      throw fail(e.message, 'Pick another name for it, e.g. pi_1.')
    throw inTypedNames(explained(withPos(e, typed.inputPos)), angle)
  } finally {
    ce.popScope()
  }
}

/**
 * The typed input as the calculator reads it in `angle`. In degree mode each trigonometric name is read as
 * its degree version; the positions still map back to what was typed, past both rewrites.
 */
function readAs(input: string, vars: Vars, angle: Angle): TypedText {
  // a comment is blanked, so a line break inside a comment reads as the line break it is typed as
  const prefixed = readPrefixes(maskComments(input))
  const typed = typedText(prefixed.text, namesBound(input, vars))
  const read = translate(typed.text, angle, ownedNames(input, vars))
  return {
    text: read.text,
    inputPos: (pos) => endOfCode(input, prefixed.inputPos(typed.inputPos(read.inputPos(pos)))),
  }
}

/**
 * An error past the last code character of an input that ends in a comment sits where it would without the comment,
 * so the comment does not move the position the error reports.
 */
function endOfCode(input: string, pos: number): number {
  const masked = maskComments(input)
  const end = masked.trimEnd().length
  return pos > end && masked.slice(end) !== input.slice(end) ? end : pos
}

/**
 * The names the user owns in `input`: every variable, each name it defines, and the parameters of a function it
 * defines; the user functions among them own their names where called too. A degree translation leaves an owned name
 * alone where it is owned, so `tan = 0.2` keeps its value, and `arcsin(x) = 7*x` keeps its call.
 */
export function ownedNames(input: string, vars: Vars): Owned {
  const names = new Set(Object.keys(vars))
  const functions = new Set(Object.keys(vars).filter((name) => funcOf(vars, name) !== undefined))
  for (const statement of maskCode(input).split(';')) {
    if (!hasEquation(statement)) continue
    const [lhs] = splitAtEquals(statement)
    const fn = functionHead(lhs)
    if (fn) {
      functions.add(fn.name)
      names.add(fn.name)
    }
    const plain = /^\s*([A-Za-z_]\w*)\s*$/.exec(lhs)
    if (plain) names.add(plain[1])
    fn?.params.forEach((param) => names.add(param))
  }
  return { functions, names }
}

/** An error from math.js names a degree function as the radian one the user typed, so the message reads as typed. */
function inTypedNames(error: unknown, angle: Angle): unknown {
  if (angle === 'rad' || !(error instanceof Error)) return error
  error.message = radianText(error.message)
  const { hint } = error as { hint?: string }
  if (typeof hint === 'string') Object.assign(error, { hint: radianText(hint) })
  return error
}

/**
 * The names an input binds before its percent words are read: the parameters of a function
 * definition, so `f(of) = 7 % of` reads `of` as a name, like a defined variable.
 */
function namesBound(input: string, vars: Vars): Vars {
  const [lhs, rhs] = splitAtEquals(input)
  const fn = rhs === undefined || lhs === undefined ? undefined : functionHead(lhs)
  if (!fn) return vars
  return { ...vars, ...Object.fromEntries(fn.params.map((param) => [param, ''])) }
}

/** A math.js syntax error with `pos`, the 0-based index where parsing failed, in the typed input; any other error passes on. */
function withPos(e: unknown, inputPos: (pos: number) => number = (pos) => pos): unknown {
  const char = (e as { char?: number }).char
  if (typeof char === 'number') {
    return Object.assign(new Error((e as Error).message.replace(/ \(char \d+\)$/, '')), {
      pos: inputPos(char - 1),
    })
  }
  const pos = (e as { pos?: number }).pos
  return typeof pos === 'number' ? Object.assign(e as Error, { pos: inputPos(pos) }) : e
}

// the base each prefix stands for, named in the message about a bad digit
const BASE_NAMES = new Map([
  ['0b', 'binary'],
  ['0x', 'hexadecimal'],
  ['0o', 'octal'],
])

/** What math.js or the symbolic engine rejected, in the calculator's words, and what to write instead. */
const REJECTIONS: readonly {
  readonly pattern: RegExp
  readonly message?: string | ((literal: string) => string)
  readonly hint: string
}[] = [
  {
    pattern:
      /^Unsupported math\.js constant of type (string|boolean)|^Cannot convert ".*" to a number/,
    message: 'Text and true or false are not values here',
    hint: 'Write a number, name or unit, e.g. 3 cm.',
  },
  {
    pattern: /^Unsupported math\.js|^No access to property|^Cannot access method/,
    message: 'This input is not supported here',
    hint: 'Write numbers, names, units, brackets and + - * / ^; use = for an equation.',
  },
  {
    pattern: /^Units do not match/,
    hint: 'Both sides must measure the same thing, e.g. length with length.',
  },
  {
    pattern: /^Cannot compare units/,
    hint: 'Write both sides in the same unit, e.g. 5 km = 5000 @m.',
  },
  {
    pattern:
      /^Unexpected type of argument in function to |^The target of "to" must be a unit|^Cannot convert to a unit with a value/,
    hint: 'Convert to a unit alone, e.g. 5 @m to km.',
  },
  {
    pattern: /^Unexpected type of argument in function ln /,
    message: 'ln needs a number, not a unit',
    hint: 'Take the logarithm of a number, e.g. ln(5).',
  },
  {
    pattern: /^Unexpected type of argument in function \w+ .*Unit/,
    message: "A number and a unit can't be added, subtracted or compared",
    hint: 'Give both the same unit, e.g. 3 cm + 2 cm.',
  },
  {
    pattern: /^Unit in function \w+ is no angle/,
    hint: 'A trig function takes a number, not a unit, e.g. sin(2).',
  },
  {
    pattern: /^Unexpected type of argument in function \w+ .*actual: Complex/,
    message: 'This function takes real numbers, not complex ones',
    hint: 'Use a real number, e.g. 3 mod 2.',
  },
  {
    pattern:
      /^Too few arguments in function |^Cannot read properties of undefined \(reading 'compile'\)/,
    message: 'A function is missing an argument',
    hint: 'Give it the arguments it takes, e.g. sqrt(4) or gcd(12, 18).',
  },
  {
    pattern: /^'\w+' is not a function/,
    message: 'A constant takes no brackets',
    hint: 'Write the constant alone, e.g. 2e.',
  },
  {
    pattern: /dimension|must be \d+ dimensional|must be square/i,
    hint: 'Check the sizes: matrix rows need equal length, a product needs its sizes to fit, and a power needs a square matrix.',
  },
  { pattern: /must be an integer/, hint: 'A matrix power takes a whole number, e.g. [1,2;3,4]^2.' },
  {
    pattern: /^String "(0[box])" is not a valid number$/,
    message: (literal) => `"${literal}" needs digits after its prefix`,
    hint: 'Write the digits after the prefix, e.g. 0b101, 0xff or 0o17.',
  },
  {
    pattern: /^String "(0[box][^"]*)" is not a valid number$/,
    message: (literal) =>
      `"${literal}" is not a valid ${BASE_NAMES.get(literal.slice(0, 2))} number`,
    hint: 'Use only the digits of that base, e.g. 0b101, 0xff or 0o17.',
  },
  {
    pattern: /^String "(0[box][^"]*)" is out of range$/,
    message: (literal) => `"${literal}" does not fit its bit size`,
    hint: 'Give a bit size that fits, e.g. 0xffi16, or multiply by i, e.g. 0b1 * i.',
  },
  {
    pattern: /^\[DecimalError\] Invalid argument: (\S+)$/,
    message: (literal) => `"${literal}" can't be read as a number`,
    hint: 'Drop the bit size to keep a decimal point, e.g. 0b1.1, or drop the point, e.g. 0b11i8.',
  },
  {
    pattern: /^String "([^"]*)" is not a valid number$/,
    message: (literal) => `"${literal}" is not a number`,
    hint: 'Give number a number, e.g. number(0xff).',
  },
]

/**
 * The error with a hint when math.js or the symbolic engine rejected input the calculator reads, keeping
 * the original as its cause. Any other error, a programming error among them, passes on unchanged.
 */
function explained(e: unknown): unknown {
  if (!(e instanceof Error) || 'hint' in e) return e
  for (const { pattern, message, hint } of REJECTIONS) {
    const match = pattern.exec(e.message)
    if (match === null) continue
    const { pos } = e as { pos?: number }
    return Object.assign(new Error(messageOf(message, match[1] ?? '', e.message), { cause: e }), {
      hint,
      ...(pos === undefined ? {} : { pos }),
    })
  }
  return e
}

/** The app's words for a rejection: the quoted literal from the match, or the original text when there is no message. */
function messageOf(
  message: string | ((literal: string) => string) | undefined,
  literal: string,
  original: string,
): string {
  if (message === undefined) return original
  return typeof message === 'string' ? message : message(literal)
}

/** Cut `input` around the 0-based position `pos` of a syntax error. */
export function locate(input: string, pos: number): Where {
  const end = input.indexOf('\n', pos)
  const lineEnd = end < 0 ? input.length : end
  const onLine = pos < lineEnd
  return {
    before: input.slice(0, pos),
    at: onLine ? input[pos] : '\u00a0',
    after: onLine ? input.slice(pos + 1, lineEnd) : '',
    col: pos - (input.lastIndexOf('\n', pos - 1) + 1),
    rest: input.slice(lineEnd + 1),
  }
}

/** Split at any of `seps`, but not inside brackets (`[1,2;3,4]`); trims and drops empty parts. */
function splitTopLevel(input: string, seps: string): string[] {
  const code = maskForSplitting(input)
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < code.length; i++) {
    const c = code[i]
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) depth = Math.max(0, depth - 1)
    else if (depth === 0 && seps.includes(c)) {
      out.push(input.slice(start, i))
      start = i + 1
    }
  }
  out.push(input.slice(start))
  return out.map((s) => s.trim()).filter(Boolean)
}

/**
 * Statements are separated by `;` or a newline. A part with only a comment is no statement, unless every part is one:
 * then the first stays, so a line that is only a comment is still refused as nothing to calculate.
 */
export function splitStatements(input: string): string[] {
  const parts = splitTopLevel(input, ';\n')
  const statements = parts.filter((part) => !isBlank(part))
  return statements.length > 0 ? statements : parts.slice(0, 1)
}

/** True when the text ends a statement: a `;`, or a newline, before any trailing spaces. */
export function endsStatement(text: string): boolean {
  const body = text.trimEnd()
  return body.endsWith(';') || text.slice(body.length).includes('\n')
}

const isStr = (v: unknown): v is string => typeof v === 'string'
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

const isWhere = (w: unknown) =>
  isObj(w) && [w.before, w.at, w.after, w.rest].every(isStr) && typeof w.col === 'number'

/** A saved curve reads as x alone: any other name would be a value that changes later, so it is not kept. */
const isCurveText = (text: unknown): boolean => {
  if (!isStr(text)) return false
  try {
    return unknowns(parse(text)).every((name) => name === PLOT_VARIABLE)
  } catch {
    return false
  }
}

const isPlot = (plot: unknown): plot is string[] =>
  Array.isArray(plot) && plot.length > 0 && plot.every(isCurveText)

/** A number as String writes it, including Infinity, which JSON would otherwise have stored as null. */
const NUMBER_TEXT = /^-?(Infinity|\d+(\.\d+)?(e[+-]?\d+)?)$/

export const isInterval = (area: unknown): area is Interval =>
  isObj(area) &&
  isStr(area.from) &&
  isStr(area.to) &&
  [area.from, area.to].every((t) => NUMBER_TEXT.test(t))

const isRoots = (roots: unknown): roots is number[] =>
  Array.isArray(roots) && roots.length > 0 && roots.every((r) => Number.isFinite(r))

const isEntry = (e: unknown): e is Entry =>
  isObj(e) &&
  [e.input, e.inputTex, e.numeric, e.symbolic, e.symbolicTex].every(isStr) &&
  (e.kind === undefined || (isStr(e.kind) && ['expr', 'def', 'eq'].includes(e.kind))) &&
  (e.error === undefined || isStr(e.error)) &&
  (e.hint === undefined || isStr(e.hint)) &&
  (e.where === undefined || isWhere(e.where)) &&
  (e.ans === undefined || (isStr(e.ans) && (e.ans === '' || parses(e.ans))))

const parses = (src: string) => {
  try {
    parse(src)
    return true
  } catch {
    return false
  }
}

/** A numeric that math.js printed as an object was saved before that was blanked, so it shows nothing. */
function withoutObjectNumeric(entry: Entry): Entry {
  return entry.numeric.includes('[object ') ? { ...entry, numeric: '' } : entry
}

/**
 * An entry keeps its result when its saved plot is malformed; only the plot and what it shows are dropped.
 * The shade and the roots are kept only with a plot, and each only when it is well formed.
 */
function withSavedPlot(entry: Entry): Entry {
  const kept: Entry = { ...entry }
  if (entry.plot !== undefined && !isPlot(entry.plot)) delete kept.plot
  if (kept.plot === undefined) {
    delete kept.area
    delete kept.roots
    return kept
  }
  if (kept.area !== undefined && !isInterval(kept.area)) delete kept.area
  if (kept.roots !== undefined && !isRoots(kept.roots)) delete kept.roots
  return kept
}

/** The version of saved state: 2 writes single-letter units with @. Older saves are marked once, on load. */
export const STATE_VERSION = 2

/** Rebuild saved state, dropping anything malformed (storage may be stale or hand-edited). */
export function restore(raw: unknown): { history: Entry[]; vars: Vars; migrated: boolean } {
  const { history, vars } = isObj(raw) ? raw : {}
  const kept = {
    history: Array.isArray(history)
      ? history.filter(isEntry).map(withoutObjectNumeric).map(withSavedPlot)
      : [],
    vars: Object.fromEntries(
      Object.entries(isObj(vars) && !Array.isArray(vars) ? vars : {}).filter(
        (kv): kv is [string, string] => isStr(kv[1]) && parses(kv[1]),
      ),
    ),
  }
  const current = isObj(raw) && typeof raw.version === 'number' && raw.version >= STATE_VERSION
  if (!isObj(raw) || current) return { ...kept, migrated: false }
  return { ...markSavedUnits(kept), migrated: true }
}
