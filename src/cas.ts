import { ComputeEngine, type Expression, type MathJsonExpression } from '@cortex-js/compute-engine'
import {
  isConstantNode,
  evaluate,
  isOperatorNode,
  isSymbolNode,
  numberText,
  RESULT_DIGITS,
  roundNumber,
} from './math.ts'
import type { MathNode } from 'mathjs'
import { DIGITS_HEAD, isEvaluable, mathText, unquoteNames } from './mathtext.ts'
import { integral } from './quadrature.ts'
import { ReservedNameError, toMathJson } from './mathjson.ts'

export type CommandName =
  'diff' | 'expand' | 'factor' | 'integrate' | 'limit' | 'simplify' | 'solve'

/** What a command takes, and an example of it for the hints. */
export const COMMANDS: Readonly<Record<CommandName, { usage: string; example: string }>> = {
  diff: { usage: 'diff(expr [, var])', example: 'diff(a*x, x)' },
  expand: { usage: 'expand(expr)', example: 'expand((x+1)^2)' },
  factor: { usage: 'factor(expr)', example: 'factor(x^2-1)' },
  integrate: {
    usage: 'integrate(expr [, var]) or integrate(expr, [var,] a, b)',
    example: 'integrate(a*x, x)',
  },
  limit: { usage: 'limit(expr, [var,] point)', example: 'limit(a*x, x, 0)' },
  simplify: { usage: 'simplify(expr)', example: 'simplify(x+x)' },
  solve: { usage: 'solve(lhs = rhs [, var])', example: 'solve(a*x = 2, x)' },
}

export const isCommandName = (name: string): name is CommandName => Object.hasOwn(COMMANDS, name)

/** One argument as typed, `offset` where its text starts and `end` where it stops (at its comma or closing bracket) within the whole input. */
export interface Argument {
  readonly text: string
  readonly offset: number
  readonly end: number
}

/** A command call in the input: `start` and `end` bound it, `open` is its opening bracket, `closed` is false when its bracket is missing. */
export interface Call {
  readonly name: CommandName
  readonly start: number
  readonly open: number
  readonly end: number
  readonly closed: boolean
  readonly args: readonly Argument[]
}

/** The arguments by their part: the expression, the variable when one is given, and what follows (bounds or a point). */
export interface Roles {
  readonly expr: Argument
  readonly variable: Argument | undefined
  readonly after: readonly Argument[]
}

/**
 * A quote after one of these is math.js's transpose, as in `A'`, not the start of a string. Shared by the
 * masks here and the bracket count in preview, so both read a quote the same way.
 */
export const VALUE_END = /[\p{L}\p{N}_)\]}'!%.]/u

/**
 * The input with its comments and strings blanked to spaces, the same length: a command written inside one
 * is not run, and the positions still match the input.
 */
export function maskCode(input: string): string {
  return mask(input, ' ', ' ')
}

/**
 * The input with its comments and its closed strings blanked, the same length. An unclosed quote is code here,
 * so it hides nothing that follows it: this is what statements and arguments are split on.
 */
export function maskForSplitting(input: string): string {
  return mask(input, ' ', ' ', (open) => hasClosingQuote(input, open))
}

/** The input with only its comments blanked: a string is text around a call, so it is kept. */
export function maskComments(input: string): string {
  return mask(input, undefined, ' ')
}

/**
 * The input with each string as `q` and each comment as `#`, the same length. Neither mark is a space,
 * so a pattern that skips spaces cannot run from code into a string or comment.
 */
export function maskOperands(input: string): string {
  return mask(input, 'q', '#')
}

/** The input without its comments, and the spaces that stood right before each one. */
export function withoutComments(input: string): string {
  const kinds = kindsOf(input, () => true)
  const kept: string[] = []
  input.split('').forEach((c, i) => {
    if (kinds[i] !== 'comment') kept.push(c)
    else while (kept.at(-1) === ' ') kept.pop()
  })
  return kept.join('')
}

/** True when the last line of `text` has a comment, so text typed after it on that line would be commented out. */
export function endsInComment(text: string): boolean {
  const lineStart = text.lastIndexOf('\n') + 1
  return kindsOf(text, () => true)
    .slice(lineStart)
    .includes('comment')
}

type Kind = 'code' | 'string' | 'comment'

function mask(
  input: string,
  stringMark: string | undefined,
  commentMark: string,
  opensString: (open: number) => boolean = () => true,
): string {
  const kinds = kindsOf(input, opensString)
  return input
    .split('')
    .map((c, i) => {
      if (kinds[i] === 'comment') return commentMark
      if (kinds[i] === 'string' && stringMark !== undefined) return stringMark
      return c
    })
    .join('')
}

/**
 * What each character is: a comment runs to its line break, a string to the quote that closes it. A line break
 * outside brackets ends the value before it, so a quote on the next line is not a transpose of that value.
 */
export function kindsOf(input: string, opensString: (open: number) => boolean): Kind[] {
  const kinds: Kind[] = input.split('').map((): Kind => 'code')
  let quote: string | undefined
  let inComment = false
  let depth = 0
  // the last character outside a string, which says whether a quote opens a string or is transpose
  let previous = ''
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if (inComment) {
      if (c === '\n') {
        inComment = false
        if (depth === 0) previous = ''
      } else kinds[i] = 'comment'
    } else if (quote !== undefined) {
      kinds[i] = 'string'
      if (c === '\\' && i + 1 < input.length) kinds[++i] = 'string'
      else if (c === quote) {
        quote = undefined
        previous = c
      }
    } else if (c === '#') {
      inComment = true
      kinds[i] = 'comment'
    } else if (opensQuote(c, previous) && opensString(i)) {
      quote = c
      kinds[i] = 'string'
    } else {
      if (c === '\n' && depth === 0) previous = ''
      else if (c.trim()) previous = c
      if (OPENERS.includes(c)) depth++
      else if (CLOSERS.includes(c)) depth = Math.max(0, depth - 1)
    }
  }
  return kinds
}

const opensQuote = (c: string, previous: string) =>
  c === '"' || (c === "'" && !VALUE_END.test(previous))

/** True when the quote at `open` is closed later, so it starts a string; an unclosed one is code. */
function hasClosingQuote(input: string, open: number): boolean {
  const quote = input[open]
  for (let i = open + 1; i < input.length; i++) {
    if (input[i] === '\\') i++
    else if (input[i] === quote) return true
  }
  return false
}

const OPENERS = '([{'
const CLOSERS = ')]}'
// a name that is part of an identifier (x2diff) is not a call; a number before one (2diff) is
const CALL_START = new RegExp(
  `(?<![.])(?<![A-Za-z_]\\w*)(${Object.keys(COMMANDS).join('|')})\\s*\\(`,
  'g',
)

/** Every command call in `input`, nested ones too, in the order they start. */
export function findCalls(input: string): Call[] {
  const code = maskCode(input)
  const calls: Call[] = []
  for (const match of code.matchAll(CALL_START)) {
    const name = match[1]
    if (isCommandName(name)) calls.push(callAt(code, input, name, match.index))
  }
  return calls
}

function callAt(code: string, input: string, name: CommandName, start: number): Call {
  const open = code.indexOf('(', start)
  const close = closingIndex(code, open)
  const closed = close >= 0
  return {
    name,
    start,
    open,
    end: closed ? close + 1 : input.length,
    closed,
    args: argumentsIn(code, input, open + 1, closed ? close : input.length),
  }
}

export function closingIndex(code: string, open: number): number {
  let depth = 0
  for (let i = open; i < code.length; i++) {
    if (OPENERS.includes(code[i])) depth++
    else if (CLOSERS.includes(code[i])) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/** The arguments between `from` and `to`, split at commas that are not inside brackets. */
export function argumentsIn(code: string, input: string, from: number, to: number): Argument[] {
  if (!code.slice(from, to).trim()) return []
  const args: Argument[] = []
  let start = from
  let depth = 0
  for (let i = from; i < to; i++) {
    if (OPENERS.includes(code[i])) depth++
    else if (CLOSERS.includes(code[i])) depth--
    else if (code[i] === ',' && depth === 0) {
      args.push(argumentAt(input, start, i))
      start = i + 1
    }
  }
  args.push(argumentAt(input, start, to))
  return args
}

function argumentAt(input: string, from: number, to: number): Argument {
  const raw = input.slice(from, to)
  return { text: raw.trim(), offset: from + raw.length - raw.trimStart().length, end: to }
}

/** The roles of a call's arguments, or undefined when the count fits no form of the command. */
export function rolesOf({ name, args }: Call): Roles | undefined {
  const [expr, ...rest] = args
  if (!expr) return undefined
  const count = args.length
  switch (name) {
    case 'diff':
    case 'solve':
      return count <= 2 ? { expr, variable: rest[0], after: [] } : undefined
    case 'expand':
    case 'factor':
    case 'simplify':
      return count === 1 ? { expr, variable: undefined, after: [] } : undefined
    case 'limit':
      if (count === 2) return { expr, variable: undefined, after: rest }
      return count === 3 ? { expr, variable: rest[0], after: rest.slice(1) } : undefined
    case 'integrate':
      if (count <= 2) return { expr, variable: rest[0], after: [] }
      if (count === 3) return { expr, variable: undefined, after: rest }
      return count === 4 ? { expr, variable: rest[0], after: rest.slice(1) } : undefined
  }
}

/** What a calculus command works on: the variable, the expression and its parameters, and its bounds or point. */
export interface Problem {
  readonly variable: string
  /** the expression, its other names expanded and the variable left free */
  readonly expr: MathNode
  /** the other free names, which take sample values when a result is checked */
  readonly parameters: readonly string[]
  /** the bounds of an integral; absent for an indefinite one */
  readonly bounds?: readonly [MathNode, MathNode]
  /** the point a limit approaches */
  readonly point?: MathNode
}

/** The exact result of a command: its text, its typeset form as Compute Engine gives it, and its value when it has no unknowns. */
export interface Exact {
  readonly symbolic: string
  readonly latex: string
  readonly numeric: string
}

/** The sample values a result with parameters is checked at, by the order of the names. */
export const PARAMETER_VALUES = [0.7, -1.3, 0.4, -1.9]
/** Points where an antiderivative is compared with its integrand; a point where either is undefined is skipped. */
const CHECK_POINTS = [0.31, -0.57, 1.13, -1.77, 2.39, -0.43, 0.87, 1.41]
// offsets from a constant of the integrand, so the points land just inside a shifted domain such as sqrt(x-1000)
const CONSTANT_OFFSETS = [0.31, 1.13, 2.39, 0.57, 1.77]
const MIN_CHECKS = 3
const SLOPE_TOLERANCE = 1e-7
const VALUE_TOLERANCE = 1e-6
// a computation that runs longer than this is refused, rather than left to block the page
const TIME_LIMIT_MS = 2000
// a limit at infinity that Compute Engine cannot find runs for about half a second before it is refused, and
// a slow machine can take longer, so it gets more time than a plain computation
const LIMIT_TIME_LIMIT_MS = 6000

export function parameterSamples(names: readonly string[]): Record<string, number> {
  return Object.fromEntries(
    names.map((name, i) => [name, PARAMETER_VALUES[i % PARAMETER_VALUES.length]]),
  )
}

// Compute Engine writes what it could not do with these heads, and a failed step as these values
const UNSOLVED_HEADS: ReadonlySet<unknown> = new Set([
  'D',
  'Derivative',
  'ExpandAll',
  'Factor',
  'Integrate',
  'Limit',
  'Apply',
  'Error',
])
const UNSOLVED_VALUES: ReadonlySet<unknown> = new Set([
  'NaN',
  'Indeterminate',
  'ComplexInfinity',
  'Undefined',
])
const INFINITY_TEXT: Readonly<Record<string, string>> = {
  PositiveInfinity: 'Infinity',
  NegativeInfinity: '-Infinity',
}

const engine = new ComputeEngine()

/** `work` in its own scope under the time limit; a refusal by the limit or the engine gives undefined. */
function guarded<T>(work: () => T | undefined, timeLimitMs = TIME_LIMIT_MS): T | undefined {
  engine.pushScope()
  try {
    // the limit's signature is not generic over a result type, so the result is typed here
    const run = (): T | undefined => work()
    return engine.withTimeLimit({ ms: timeLimitMs, label: 'cas' }, run as never) as T | undefined
  } catch (e) {
    if (e instanceof ReservedNameError) throw e
    return undefined
  } finally {
    engine.popScope()
  }
}

function unsolved(json: unknown): boolean {
  if (typeof json === 'string') return UNSOLVED_VALUES.has(json)
  return Array.isArray(json) && (UNSOLVED_HEADS.has(json[0]) || json.some(unsolved))
}

/** The first function in `json` that Compute Engine does not know: it would be left as it is. */
export function unknownHead(json: unknown): string | undefined {
  if (!Array.isArray(json)) return undefined
  const [head] = json
  if (typeof head === 'string' && !engine.lookupDefinition(head)) return head
  for (const part of json) {
    const found = unknownHead(part)
    if (found !== undefined) return found
  }
  return undefined
}

/** The value of `json`, or undefined when it is refused or not solved. */
function evaluated(json: MathJsonExpression): Expression | undefined {
  if (unknownHead(json) !== undefined) return undefined
  const value = engine.expr(json, { form: 'raw' }).evaluate()
  return unsolved(value.json) ? undefined : value
}

/** The expression as Compute Engine reads it, with `variable` free: a name equal to a unit stays a name. */
const jsonOf = (node: MathNode, variable: string): MathJsonExpression =>
  toMathJson(node, new Set([variable]))

export const INFINITY_NAMES: ReadonlySet<string> = new Set(['Infinity', 'inf'])
const isInfinity = (node: MathNode) => isSymbolNode(node) && INFINITY_NAMES.has(node.name)

/** A bound or a point: Infinity, inf and -Infinity are the infinite values, anything else converts as usual. */
function boundJson(node: MathNode, variable: string): MathJsonExpression {
  if (isInfinity(node)) return 'PositiveInfinity'
  if (isOperatorNode(node) && node.fn === 'unaryMinus' && isInfinity(node.args[0]))
    return 'NegativeInfinity'
  return jsonOf(node, variable)
}

type Evaluator = (values: Record<string, number>) => number | undefined

/** `node` as a function of its names; undefined where math.js gives no real number. */
function evaluatorOf(node: MathNode): Evaluator {
  const compiled = node.compile()
  return (values) => {
    try {
      const value: unknown = compiled.evaluate(values)
      return typeof value === 'number' ? value : undefined
    } catch {
      return undefined
    }
  }
}

/** A bound's value under `values`; the infinite bounds are infinite. */
function boundValue(node: MathNode, values: Record<string, number>): number | undefined {
  if (isInfinity(node)) return Infinity
  if (isOperatorNode(node) && node.fn === 'unaryMinus' && isInfinity(node.args[0])) return -Infinity
  return evaluatorOf(node)(values)
}

/** A bound's value when it has no unknown, the infinite bounds included; undefined when it has no number. */
export const numericBound = (node: MathNode): number | undefined => {
  const value = boundValue(node, {})
  return value === undefined || Number.isNaN(value) ? undefined : value
}

/** The real value of `expr` at `values`, or undefined when it is not a finite real number there. */
function realValue(expr: Expression, values: Record<string, number>): number | undefined {
  const { re, im } = expr.subs(values).N()
  return im === 0 && Number.isFinite(re) ? re : undefined
}

function agrees(a: number, b: number, tolerance: number): boolean {
  return Math.abs(a - b) <= tolerance * (1 + Math.abs(a))
}

/** The derivative of an antiderivative matches the integrand at every point both are defined. */
export function checkPointsFor(expr: MathNode): number[] {
  const anchors = constantsIn(expr).flatMap((c) => [c, -c])
  const around = anchors.flatMap((a) => CONSTANT_OFFSETS.flatMap((o) => [a + o, a - o]))
  return [...CHECK_POINTS, ...around]
}

/** The nonzero numbers written in an expression. */
function constantsIn(expr: MathNode): number[] {
  const values: number[] = []
  expr.traverse((n) => {
    if (isConstantNode(n) && typeof n.value === 'number' && n.value !== 0) values.push(n.value)
  })
  return values
}

function antiderivativeHolds(
  antiderivative: Expression,
  problem: Problem,
  samples: Record<string, number>,
): boolean {
  const slope = evaluated(['D', antiderivative.json, problem.variable])
  if (!slope) return false
  const integrand = evaluatorOf(problem.expr)
  let checked = 0
  for (const x of checkPointsFor(problem.expr)) {
    const values = { ...samples, [problem.variable]: x }
    const want = integrand(values)
    const got = realValue(slope, values)
    if (want === undefined || got === undefined) continue
    if (!agrees(want, got, SLOPE_TOLERANCE)) return false
    checked++
  }
  return checked >= MIN_CHECKS
}

/** A definite value equals the quadrature of the integrand between the bounds, at the sample parameters. */
function definiteHolds(
  value: Expression,
  problem: Problem,
  samples: Record<string, number>,
): boolean {
  const [lower, upper] = problem.bounds ?? []
  if (!lower || !upper) return false
  const exact = realValue(value, samples)
  const lo = boundValue(lower, samples)
  const hi = boundValue(upper, samples)
  if (exact === undefined || lo === undefined || hi === undefined) return false
  const integrand = evaluatorOf(problem.expr)
  const quadrature = integral((x) => integrand({ ...samples, [problem.variable]: x }), lo, hi)
  return quadrature !== undefined && agrees(exact, quadrature, VALUE_TOLERANCE)
}

// the approximation beside an exact result shows fewer digits, as the exact text is the answer
const APPROXIMATE_DIGITS = 12

const numericText = (value: Expression): string => {
  if (value.unknowns.length) return ''
  const { re, im } = value.N()
  return im === 0 ? numberText(re, APPROXIMATE_DIGITS) : ''
}

/**
 * `json` with each number in it replaced by `change` of the number and its leaf, which keeps the leaf
 * when it gives it back. Compute Engine writes a float with many digits as {num: text}, so both forms are numbers.
 */
function mapNumbers(
  json: MathJsonExpression,
  change: (leaf: MathJsonExpression, value: number) => MathJsonExpression,
): MathJsonExpression {
  const value = numberValueOf(json)
  if (value !== undefined) return change(json, value)
  if (!Array.isArray(json)) return json
  const [head, ...args] = json
  const mapped = args.map((arg) => mapNumbers(arg, change))
  return mapped.every((arg, i) => arg === args[i]) ? json : [head, ...mapped]
}

function numberValueOf(json: MathJsonExpression): number | undefined {
  if (typeof json === 'number') return json
  if (typeof json === 'object' && json !== null && !Array.isArray(json) && 'num' in json)
    return Number(json.num)
  return undefined
}

/**
 * A root with each non-integer double in it rounded to RESULT_DIGITS. A whole number is kept, since
 * Compute Engine writes exact integers as plain numbers too; exact parts such as fractions stay as they are.
 */
const roundedJson = (json: MathJsonExpression): MathJsonExpression =>
  mapNumbers(json, (leaf, value) =>
    Number.isInteger(value) ? leaf : roundNumber(value, RESULT_DIGITS),
  )

/** `json` with each whole float such as 1.0 written as a plain number, which reads without a decimal point. */
const plainIntegers = (json: MathJsonExpression): MathJsonExpression =>
  mapNumbers(json, (leaf, value) => (Number.isSafeInteger(value) ? value : leaf))

/** The root as shown: its doubles rounded, so a root of a cubic is short; the root itself is kept. */
export function roundedRoot(root: Expression): Expression {
  const json = roundedJson(root.json)
  return json === root.json ? root : engine.expr(json)
}

/**
 * `json` with each real odd root or power of a negative number written with the magnitude of its base and its sign
 * outside. math.js reads a negative base as the principal complex root, so the text would name another root. This
 * works on the JSON only: Compute Engine folds such a sign back into the root when it canonicalizes again.
 */
function realRootsWritten(json: MathJsonExpression): MathJsonExpression {
  if (!Array.isArray(json)) return json
  const [head, ...args] = json as [string, ...MathJsonExpression[]]
  const mapped = args.map(realRootsWritten)
  const real = realOddPower(head, mapped)
  if (real !== undefined) return real
  return mapped.every((arg, i) => arg === args[i]) ? json : [head, ...mapped]
}

/** `json` with each number past a double's range marked, so that a root is written with its digits. */
function digitsMarked(json: MathJsonExpression): MathJsonExpression {
  if (Array.isArray(json)) {
    const [head, ...args] = json as unknown as [string, ...MathJsonExpression[]]
    return [head, ...args.map(digitsMarked)]
  }
  const num = typeof json === 'object' ? (json as { num?: unknown }).num : undefined
  return typeof num === 'string' ? [DIGITS_HEAD, num] : json
}

/** The magnitude of a negative base: a number or a sum is negated term by term, so the text reads as a plain value. */
function negatedBase(base: MathJsonExpression): MathJsonExpression {
  if (typeof base === 'number') return -base
  if (!Array.isArray(base)) return ['Negate', base]
  if (base[0] === 'Negate' && base.length === 2) return base[1]
  if (base[0] === 'Add') {
    const [, ...terms] = base as unknown as [string, ...MathJsonExpression[]]
    return ['Add', ...terms.map(negatedBase)]
  }
  return ['Negate', base]
}

/** The real value of Root(b, n) or Power(b, p/q) for a negative b and odd n or q, with the magnitude of b written. */
function realOddPower(head: string, args: MathJsonExpression[]): MathJsonExpression | undefined {
  if (args.length !== 2) return undefined
  const [base, index] = args
  if (head === 'Root' && isOddIndex(index) && isNegativeReal(base))
    return ['Negate', ['Root', negatedBase(base), index]]
  if (head === 'Power' && isOddRational(index) && isNegativeReal(base)) {
    const [, p, q] = index as ['Rational', number, number]
    const power: MathJsonExpression = ['Power', negatedBase(base), ['Rational', p, q]]
    // (b^(1/q))^p with b^(1/q) = -(-b)^(1/q): the sign is minus for an odd p
    return p % 2 === 0 ? power : ['Negate', power]
  }
  return undefined
}

const isOddIndex = (index: MathJsonExpression): boolean =>
  typeof index === 'number' && Number.isInteger(index) && index > 0 && index % 2 === 1

const isOddRational = (index: MathJsonExpression): boolean =>
  Array.isArray(index) &&
  index.length === 3 &&
  index[0] === 'Rational' &&
  Number.isInteger(index[1]) &&
  isOddIndex(index[2])

const isNegativeReal = (base: MathJsonExpression): boolean => {
  const { re, im } = engine.expr(base).N()
  if (!Number.isNaN(re)) return im === 0 && re < 0
  return isNegativeByMathJs(base)
}

/** The sign of a base Compute Engine cannot evaluate, read from its math.js text; false when math.js cannot either. */
function isNegativeByMathJs(base: MathJsonExpression): boolean {
  const text = mathText(base)
  if (text === undefined) return false
  try {
    const value = evaluate(text)
    return typeof value === 'number' && value < 0
  } catch {
    return false
  }
}

/**
 * The result as math.js writes it, when math.js can evaluate that text; Compute Engine's own text,
 * with its quotes on unknown names taken off, when it cannot.
 */
export function symbolicText(value: Expression): string {
  return textOf(value, false)
}

/** The text of a root of an equation, with each real odd root of a negative number written as its real value. */
export function rootText(root: Expression): string {
  return textOf(root, true)
}

function textOf(value: Expression, realRoots: boolean): string {
  const shown = foldedExpression(value)
  const json = shown.json
  if (typeof json === 'string' && Object.hasOwn(INFINITY_TEXT, json)) return INFINITY_TEXT[json]
  const text = mathText(realRoots ? digitsMarked(realRootsWritten(json)) : json)
  if (text !== undefined && isEvaluable(text)) return text
  return unquoteNames(conditionalWriting(withBaseTenLogs(json), false))
}

/** Names that stand in for each If of a condition and a value while Compute Engine writes the rest. */
const CONDITION_PREFIX = 'SumeralCondition'
const CONDITION_PLACEHOLDER = new RegExp(`(?:\\\\mathrm\\{)?"?${CONDITION_PREFIX}(\\d+)"?\\}?`, 'g')

/**
 * `json` as text, or as TeX, with each `If(condition, value)` written the way the conditional roots were before
 * Compute Engine 0.237, where it wrote its own If head: `value {condition}` in text, `(value)\left\{condition\right\}` in TeX.
 */
function conditionalWriting(json: MathJsonExpression, tex: boolean): string {
  const parts: string[] = []
  const hidden = hideConditions(json, (value, condition) => {
    const shownValue = conditionalWriting(value, tex)
    const shownCondition = conditionalWriting(condition, tex)
    parts.push(
      tex
        ? `(${shownValue})\\left\\{${shownCondition}\\right\\}`
        : `${shownValue} {${shownCondition}}`,
    )
    return `${CONDITION_PREFIX}${parts.length - 1}`
  })
  const written = tex
    ? engine.expr(hidden).toLatex({ digitGroupSeparator: '' })
    : engine.expr(hidden).toString()
  return written.replace(CONDITION_PLACEHOLDER, (_, index: string) => parts[Number(index)])
}

/** `json` with each If of a condition and a value replaced by a placeholder name, written by `write`. */
function hideConditions(
  json: MathJsonExpression,
  write: (value: MathJsonExpression, condition: MathJsonExpression) => string,
): MathJsonExpression {
  if (!Array.isArray(json)) return json
  const [head, ...args] = json as [string, ...MathJsonExpression[]]
  if (head === 'If' && args.length === 2) return write(args[1], args[0])
  return [head, ...args.map((arg) => hideConditions(arg, write))]
}

/** The LaTeX of a result, with each conditional root written as its value and its condition. */
export function conditionalLatex(value: Expression): string {
  return conditionalWriting(withBaseTenLogs(value.json), true)
}

/** Compute Engine's Log of one argument is base 10: it is written with 10 as its base, so the text reads back as base 10. */
function withBaseTenLogs(json: MathJsonExpression): MathJsonExpression {
  if (!Array.isArray(json)) return json
  const [head, ...args] = json as [string, ...MathJsonExpression[]]
  const mapped = args.map(withBaseTenLogs)
  if (head === 'Log' && mapped.length === 1) return ['Log', mapped[0], 10]
  return mapped.every((arg, i) => arg === args[i]) ? json : [head, ...mapped]
}

/** The expression with its inverse-in-degrees products folded, so its text and its TeX agree. */
export function foldedExpression(value: Expression): Expression {
  const json = value.json
  const folded = foldInexactPi(json)
  return folded === json ? value : engine.expr(folded)
}

/** A number as Compute Engine holds it: a double, or a long decimal written as { num } to keep its digits. */
type NumberLeaf = number | { num: string }
const numberLeaf = (json: unknown): json is NumberLeaf =>
  typeof json === 'number' || (typeof json === 'object' && json !== null && 'num' in json)
const isInexact = (leaf: NumberLeaf): boolean =>
  !Number.isInteger(typeof leaf === 'number' ? leaf : Number(leaf.num))

/** The leaves of an expression that are not heads: numbers and symbol names. */
function leavesOf(json: unknown): unknown[] {
  if (!Array.isArray(json)) return [json]
  return json.slice(1).flatMap((arg) => leavesOf(arg))
}

/**
 * A product or quotient with no variable in it, that holds an inexact decimal and pi, as Compute Engine writes
 * an inverse of a decimal in degrees: its value is the number it stands for, so it folds to that number.
 */
function foldsToNumber(json: MathJsonExpression): boolean {
  if (!Array.isArray(json) || (json[0] !== 'Multiply' && json[0] !== 'Divide')) return false
  const leaves = leavesOf(json)
  return (
    leaves.includes('Pi') &&
    leaves.every((leaf) => leaf === 'Pi' || numberLeaf(leaf)) &&
    leaves.some((leaf) => numberLeaf(leaf) && isInexact(leaf))
  )
}

/** The expression with each such product or quotient folded to its number, from the inside out. */
function foldInexactPi(json: MathJsonExpression): MathJsonExpression {
  if (!Array.isArray(json)) return json
  const [head, ...args] = json as [string, ...MathJsonExpression[]]
  const folded = args.map(foldInexactPi)
  const node: MathJsonExpression = folded.every((arg, i) => arg === args[i])
    ? json
    : [head, ...folded]
  if (!foldsToNumber(node)) return node
  const value = engine.expr(node).N().json
  if (!numberLeaf(value)) return node
  return roundNumber(typeof value === 'number' ? value : Number(value.num), RESULT_DIGITS)
}

function exactOf(value: Expression): Exact {
  const shown = foldedExpression(value)
  return {
    symbolic: symbolicText(shown),
    latex: conditionalLatex(shown),
    numeric: numericText(value),
  }
}

/** The derivative of `problem.expr` in its variable. */
export function differentiate(problem: Problem): Exact | undefined {
  return guarded(() => {
    const value = evaluated(['D', jsonOf(problem.expr, problem.variable), problem.variable])
    return value && exactOf(value)
  })
}

// a result with more parts than this is refused: writing it out takes seconds, and a long sum overflows the stack
const MAX_RESULT_NODES = 1000

/** The number of operators, operands and leaves in `json`. */
function nodeCount(json: MathJsonExpression): number {
  if (!Array.isArray(json)) return 1
  const [, ...args] = json
  return args.reduce((count, arg) => count + nodeCount(arg), 1)
}

/** Compute Engine leaves 0*x as it is, so a zero input is found by simplifying it. */
const isZero = (json: MathJsonExpression): boolean =>
  engine.expr(json, { form: 'raw' }).simplify().json === 0

/** The coefficient of the variable's highest power, when it is a float such as 0.5; else undefined. */
function leadingFloat(json: MathJsonExpression, variable: string): number | undefined {
  const coefficients: unknown = evaluated(['CoefficientList', json, variable])?.json
  if (!Array.isArray(coefficients)) return undefined
  const leading: unknown = coefficients[1]
  return typeof leading === 'number' && !Number.isInteger(leading) ? leading : undefined
}

/**
 * The result of `rewrite` as it is shown: a zero input is 0, and a result too large to show is refused.
 * Floats are rounded as solve rounds its roots, so a long decimal does not run on.
 */
const rewritten = (
  problem: Problem,
  rewrite: (json: MathJsonExpression) => Expression | undefined,
): Exact | undefined =>
  guarded(() => {
    const json = jsonOf(problem.expr, problem.variable)
    if (isZero(json)) return exactOf(engine.expr(0))
    const value = rewrite(json)
    return value && nodeCount(value.json) <= MAX_RESULT_NODES
      ? exactOf(roundedRoot(value))
      : undefined
  })

/**
 * The expression factored; one with no factors beyond itself, such as x^2+1, is returned as it is. A float
 * leading coefficient is taken out first, so 0.5x^2-0.5 gives 0.5 * (x - 1) * (x + 1) rather than rounded roots.
 */
export const factorize = (problem: Problem): Exact | undefined =>
  rewritten(problem, (json) => {
    const leading = leadingFloat(json, problem.variable)
    if (leading === undefined) return evaluated(['Factor', json])
    const monic = evaluated(['ExpandAll', ['Divide', json, leading]])
    const factored = monic && evaluated(['Factor', plainIntegers(monic.json)])
    return factored && evaluated(['Multiply', leading, factored.json])
  })

/** The expression multiplied out. */
export const expandAll = (problem: Problem): Exact | undefined =>
  rewritten(problem, (json) => evaluated(['ExpandAll', json]))

/** The expression in its simplest form, so x+x is 2x; a call Compute Engine does not know stays as an opaque term. */
export const simplifyAll = (problem: Problem): Exact | undefined =>
  rewritten(problem, (json) => {
    const simplified = engine.expr(json, { form: 'raw' }).simplify()
    return unsolved(simplified.json) ? undefined : simplified
  })

/** The integrand, simplified first so that Compute Engine integrates the same function. */
function simplifiedIntegrand(problem: Problem): MathJsonExpression {
  return engine.expr(jsonOf(problem.expr, problem.variable), { form: 'raw' }).simplify().json
}

/**
 * The antiderivative of `problem.expr`, or its definite integral between the bounds. A result is shown
 * only when it checks: the derivative of an antiderivative, or the quadrature of a definite integral.
 */
export function integrate(problem: Problem): Exact | undefined {
  const { variable, bounds } = problem
  return guarded(() => {
    const samples = parameterSamples(problem.parameters)
    const integrand = simplifiedIntegrand(problem)
    const limits: MathJsonExpression = bounds
      ? ['Limits', variable, boundJson(bounds[0], variable), boundJson(bounds[1], variable)]
      : ['Limits', variable, 'Nothing', 'Nothing']
    const value = evaluated(['Integrate', ['Function', integrand, variable], limits])
    if (!value) return undefined
    const holds = bounds
      ? definiteHolds(value, problem, samples)
      : antiderivativeHolds(value, problem, samples)
    return holds ? exactOf(value) : undefined
  })
}

/** The limit of `problem.expr` as its variable approaches `problem.point`. */
export function limit(problem: Problem): Exact | undefined {
  return guarded(() => {
    if (!problem.point) return undefined
    const json: MathJsonExpression = [
      'Limit',
      ['Function', jsonOf(problem.expr, problem.variable), problem.variable],
      boundJson(problem.point, problem.variable),
    ]
    const value = evaluated(json)
    return value && exactOf(value)
  }, LIMIT_TIME_LIMIT_MS)
}
