import { ComputeEngine, type Expression } from '@cortex-js/compute-engine'
import {
  abs,
  complex,
  ConstantNode,
  equal,
  evaluate,
  FunctionNode,
  isArrayNode,
  isComplex,
  isFunctionAssignmentNode,
  isFunctionNode,
  isOperatorNode,
  isSymbolNode,
  isUnit,
  parse,
  subtract,
  Unit,
  type FunctionAssignmentNode,
  type MathNode,
  type MathNumericType,
  type MathType,
} from 'mathjs'
import {
  hasEngineValue,
  isUnitName,
  NO_BOUND,
  ReservedNameError,
  toMathJson,
  type Bound,
} from './mathjson.ts'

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

export type Result = Omit<Entry, 'input' | 'error' | 'hint' | 'where'> & {
  define?: { name: string; expr: string }
}

const fail = (message: string, hint: string) => Object.assign(new Error(message), { hint })
export const EQ = /(?<![=<>!])=(?!=)/
/** True when the text has a definition or an equation at its top level, not `==`. */
export const hasEquation = (text: string): boolean => EQ.test(text)

// math.js is the only parser and owns variables; Compute Engine only simplifies and solves.
const ce = new ComputeEngine()
const str = (n: MathNode) => n.toString({ parenthesis: 'all' })
const box = (node: MathNode, bound: Bound) => ce.expr(toMathJson(node, bound), { form: 'raw' })

/** The function stored under `name`, if it is one. */
export function funcOf(vars: Vars, name: string): FunctionAssignmentNode | undefined {
  const node = Object.hasOwn(vars, name) ? parse(vars[name]) : undefined
  return node && isFunctionAssignmentNode(node) ? node : undefined
}

const ANS = 'ans'

/** `vars` with the last result as `ans`; the caller passes it alongside the variables, never stores it. */
export function withAns(vars: Vars, ans: string | undefined): Vars {
  return ans === undefined ? vars : { ...vars, [ANS]: ans }
}

/** `ans` is in `vars` only once a result exists; an empty one was too long to keep. */
function readAns(vars: Vars) {
  if (!Object.hasOwn(vars, ANS))
    throw fail(
      'No previous result to use as ans',
      'Calculate something first, e.g. 2+3, then ans*2.',
    )
  if (vars[ANS] === '')
    throw fail('previous result is too long for ans', 'Type the expression again instead of ans.')
}

/** `ans` is a name the last result fills, so it cannot be defined, called or used as a parameter. */
function reserveAns(name: string) {
  if (name === ANS)
    throw fail('"ans" is reserved for the last result', 'Use it in an expression, e.g. ans*2.')
}

export function expand(node: MathNode, vars: Vars): MathNode {
  return node.transform((n, path) => {
    if (isFunctionNode(n)) {
      const f = funcOf(vars, n.fn.name)
      if (f) {
        if (f.params.length !== n.args.length)
          throw fail(
            `${f.name} takes ${f.params.length} argument${f.params.length === 1 ? '' : 's'}, got ${n.args.length}`,
            `Call it like ${f.name}(${f.params.join(', ')}).`,
          )
        const args = n.args.map((a) => expand(a, vars))
        const body = f.expr.transform((m, p) => {
          const i = isSymbolNode(m) && p !== 'fn' ? f.params.indexOf(m.name) : -1
          return i < 0 ? m : parse(`(${str(args[i])})`)
        })
        return expand(body, vars)
      }
    }
    if (isSymbolNode(n) && path !== 'fn' && n.name === ANS) readAns(vars)
    return isSymbolNode(n) && path !== 'fn' && Object.hasOwn(vars, n.name) && !funcOf(vars, n.name)
      ? parse(`(${vars[n.name]})`)
      : n
  })
}

/** `sqrt(x) = 2` is an equation, not a redefinition of sqrt. */
const builtin = (name: string) => {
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

/** `in`/`to` parse to a `to` operator; a bare unit name is a symbol isUnitName accepts. */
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
  return node.transform((n, path) =>
    isSymbolNode(n) && path !== 'fn' && Unit.isValuelessUnit(n.name) && builtin(n.name)
      ? new FunctionNode('unit', [new ConstantNode(n.name)])
      : n,
  )
}

/** The input as written, for when math.js has no value to show. */
function echo(node: MathNode, inputTex: string): Result {
  const opts = { parenthesis: 'auto' } as const
  return {
    inputTex,
    numeric: '',
    symbolic: node.toString(opts),
    symbolicTex: node.toTex(opts).trim(),
  }
}

/** Evaluated by math.js alone, so units, list shapes and complex values survive. */
function describeWithMathJs(node: MathNode, inputTex: string): Result {
  let value: unknown
  try {
    value = unitNamesAsCalls(node).evaluate()
  } catch (e) {
    const message = (e as Error).message
    if (message.startsWith('Units do not match'))
      throw fail(message, 'Both sides must measure the same thing, e.g. length with length.')
    // a free variable or unknown function has no value yet; the input stands in for it
    if (!/^Undefined (symbol|function)/.test(message)) throw e
    return echo(node, inputTex)
  }
  const numeric = isUnit(value) ? value.format({ precision: 14 }) : String(value)
  // an object or a list of lists prints as text math.js cannot read back, so the input stands in
  if (!parses(numeric) || numeric.includes('[object ')) return { ...echo(node, inputTex), numeric }
  return {
    inputTex,
    numeric,
    symbolic: numeric,
    symbolicTex: numeric && parse(numeric).toTex(),
  }
}

/** The symbolic form Compute Engine gives `node`, with `bound` names kept as plain symbols. */
function symbolicOf(node: MathNode, bound: Bound) {
  const simplified = box(node, bound).simplify()
  return { symbolic: simplified.toString(), symbolicTex: simplified.latex }
}

/**
 * A body with a parameter in it has no value to show, and math.js would read the parameter's name
 * as a unit (t is tonne). Its symbolic form is given, or the input as written when math.js alone
 * can read it (units, lists, complex powers).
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
  if (parametric && (shadowed || needsMathJs(node, bound))) return echo(node, inputTex)
  if (needsMathJs(node, bound)) return describeWithMathJs(node, inputTex)
  if (parametric) return { inputTex, numeric: '', ...symbolicOf(node, bound) }
  let numeric = ''
  try {
    numeric = String(node.evaluate())
  } catch {
    // free variables: no numeric value, symbolic result still useful
  }
  return { inputTex, numeric, ...symbolicOf(node, bound) }
}

/** Parse `src`, which starts at `offset` within the full input, so error positions stay absolute. */
function parseAt(src: string, offset = 0): MathNode {
  try {
    return parse(src)
  } catch (e) {
    if (typeof (e as { char?: number }).char === 'number') (e as { char: number }).char += offset
    throw e
  }
}

function define(name: string, rhs: string, offset: number, vars: Vars): Result {
  reserveAns(name)
  const parsed = parseAt(rhs, offset)
  const node = expand(parsed, vars)
  if (unknowns(node).includes(name))
    throw fail(
      `${name} is defined in terms of itself`,
      `Give ${name} a value first, or use another name.`,
    )
  const result = describe(node, `${name} = ${parsed.toTex()}`)
  return {
    ...result,
    kind: 'def',
    define: { name, expr: str(node) },
    ans: answerText(node, result),
  }
}

const CALL = /^\s*([A-Za-z_]\w*)\s*\(\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*\)\s*$/
const NAME = /^\s*[A-Za-z_]\w*\s*$/

/** `f(x, y)`: how a function is written before its `=`. */
const headText = (name: string, params: readonly string[]) => `${name}(${params.join(', ')})`

/** The function a left side defines, `f(x)`, unless it calls a built-in such as `sqrt(x)`. */
function functionHead(lhs: string): { name: string; params: string[] } | undefined {
  const call = CALL.exec(lhs)
  if (!call || builtin(call[1])) return undefined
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
  const head = headText(name, params)
  return {
    ...describe(node, `${head} = ${parsed.toTex()}`, new Set(params)),
    kind: 'def' as const,
    define: { name, expr: `${head} = ${str(node)}` },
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
function refutedAt(l: MathNode, r: MathNode, v: string, root: Expression): boolean {
  try {
    const value = numericValueOf(root)
    if (!isUsable(root, value)) return false
    const scope = { [v]: value }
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

/** Roots of `l = r` for `v` that are not refuted; undefined when none remain or a free symbol is left. */
function rootsOf(l: MathNode, r: MathNode, v: string): Expression[] | undefined {
  try {
    const found = ce
      .expr(['Equal', toMathJson(l), toMathJson(r)], { form: 'raw' })
      .canonical.solve(v)
    if (isRootList(found) && found.every((root) => root.unknowns.length === 0)) {
      const kept = found.filter((root) => !refutedAt(l, r, v, root))
      if (kept.length) return kept
    }
  } catch (e) {
    if (e instanceof ReservedNameError) throw e
    // Compute Engine throws on equations it cannot handle; the caller reports that
  }
  return undefined
}

const PERIODIC = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc'])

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

function solve(lhs: string, rhs: string, offset: number, vars: Vars, store: boolean): Result {
  const [pl, pr] = [parseAt(lhs), parseAt(rhs, offset)]
  const [l, r] = [expand(pl, vars), expand(pr, vars)]
  const inputTex = `${pl.toTex()} = ${pr.toTex()}`
  const free = unknowns(l, r)
  if (!free.length) {
    const ok = String(equal(l.evaluate(), r.evaluate()))
    return { inputTex, kind: 'eq', numeric: '', symbolic: ok, symbolicTex: `\\text{${ok}}` }
  }
  if (free.length > 1)
    throw fail(
      `Can't solve for several unknowns (${free.join(', ')})`,
      'Define all but one first, e.g. y = 2, then solve again.',
    )
  const [v] = free
  const roots = rootsOf(l, r, v)
  if (!roots)
    throw fail(
      `Can't solve for ${v}`,
      `This equation can't be solved for ${v}. Try a simpler form, e.g. x^2 = 4 or 2x+1 = 7.`,
    )
  const texts = roots.map((root) => root.toString())
  const tex = roots.map((root) => root.latex)
  if (texts.length === 1)
    return {
      inputTex,
      kind: 'eq',
      numeric: '',
      // a single root can also be stored as the unknown's value
      define:
        store && storable(l, r, v, roots[0]) ? { name: v, expr: str(parse(texts[0])) } : undefined,
      symbolic: `${v} = ${texts[0]}`,
      symbolicTex: `${v} = ${tex[0]}`,
    }
  return {
    inputTex,
    kind: 'eq',
    numeric: '',
    symbolic: `${v} in {${texts.join(', ')}}`,
    symbolicTex: `${v} \\in \\{ ${tex.join(',\\ ')} \\}`,
  }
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

/** One side for an expression, two for an equation or a definition; a stray `=` or an empty side is refused. */
function sidesOf(input: string): string[] {
  const sides = input.split(EQ)
  if (sides.length > 2) {
    const parts = splitTopLevel(input, ',')
    const perStatement = parts.length > 1 && parts.every((p) => p.split(EQ).length === 2)
    throw fail(
      'Only one "=" allowed',
      perStatement
        ? `Did you mean "${parts.join('; ')}"? Separate statements with ; or a new line.`
        : 'Separate statements with ; or a new line.',
    )
  }
  if (sides.length === 2 && (!sides[0].trim() || !sides[1].trim()))
    throw fail('Nothing on one side of "="', 'Write something on both sides, e.g. x = 2+4.')
  return sides
}

function dispatch(input: string, vars: Vars, storeSolutions: boolean): Result {
  const sides = sidesOf(input)
  if (sides.length === 1) {
    const parsed = parseAt(input)
    const node = expand(parsed, vars)
    const result = describe(node, parsed.toTex())
    return { ...result, kind: 'expr', ans: answerText(node, result) }
  }
  const [lhs, rhs] = sides
  const offset = lhs.length + 1 // position of rhs within the input
  const fn = functionHead(lhs)
  if (fn) return defineFunction(fn.name, fn.params, rhs, offset, vars)
  return NAME.test(lhs)
    ? define(lhs.trim(), rhs, offset, vars)
    : solve(lhs, rhs, offset, vars, storeSolutions)
}

/**
 * The tex calculate shows for `input` as its entry's input, without evaluating or solving it: a
 * preview typesets an equation or a definition this way. Throws the syntax errors calculate would.
 */
export function typesetInput(input: string): string {
  try {
    return typesetParts(input)
  } catch (e) {
    throw withPos(e)
  }
}

function typesetParts(input: string): string {
  const sides = sidesOf(input)
  if (sides.length === 1) return parseAt(input).toTex()
  const [lhs, rhs] = sides
  const right = parseAt(rhs, lhs.length + 1).toTex()
  const fn = functionHead(lhs)
  if (fn) return `${headText(fn.name, fn.params)} = ${right}`
  if (NAME.test(lhs)) return `${lhs.trim()} = ${right}`
  return `${parseAt(lhs).toTex()} = ${right}`
}

/**
 * One input line, one rule for "=": a plain name on the left defines it,
 * anything else is an equation (checked if closed, solved if it has one unknown).
 * Syntax errors carry `pos`, the 0-based index in `input` where parsing failed.
 */
export function calculate(input: string, vars: Vars, storeSolutions = false): Result {
  // a scope per input: a name typed as a function here must not stay one for the next input
  ce.pushScope()
  try {
    return dispatch(input, vars, storeSolutions)
  } catch (e) {
    if (e instanceof ReservedNameError)
      throw fail(e.message, 'Pick another name for it, e.g. pi_1.')
    throw withPos(e)
  } finally {
    ce.popScope()
  }
}

/** A math.js syntax error with `pos`, the 0-based index where parsing failed; any other error passes on. */
function withPos(e: unknown): unknown {
  const char = (e as { char?: number }).char
  if (typeof char !== 'number') return e
  return Object.assign(new Error((e as Error).message.replace(/ \(char \d+\)$/, '')), {
    pos: char - 1,
  })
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
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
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

/** Statements are separated by `;` or a newline. */
export const splitStatements = (input: string) => splitTopLevel(input, ';\n')

/** True when the text ends a statement: a `;`, or a newline, before any trailing spaces. */
export function endsStatement(text: string): boolean {
  const body = text.trimEnd()
  return body.endsWith(';') || text.slice(body.length).includes('\n')
}

const isStr = (v: unknown): v is string => typeof v === 'string'
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

const isWhere = (w: unknown) =>
  isObj(w) && [w.before, w.at, w.after, w.rest].every(isStr) && typeof w.col === 'number'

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

/** Rebuild saved state, dropping anything malformed (storage may be stale or hand-edited). */
export function restore(raw: unknown): { history: Entry[]; vars: Vars } {
  const { history, vars } = isObj(raw) ? raw : {}
  return {
    history: Array.isArray(history) ? history.filter(isEntry) : [],
    vars: Object.fromEntries(
      Object.entries(isObj(vars) && !Array.isArray(vars) ? vars : {}).filter(
        (kv): kv is [string, string] => isStr(kv[1]) && parses(kv[1]),
      ),
    ),
  }
}
