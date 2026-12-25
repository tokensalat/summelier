import {
  isConstantNode,
  isFunctionAssignmentNode,
  isFunctionNode,
  isOperatorNode,
  isParenthesisNode,
  isSymbolNode,
  parse,
  SymbolNode,
  UNIT_MARK,
} from './math.ts'
import type { FunctionNode, MathNode, SymbolNode as SymbolNodeType } from 'mathjs'
import { isUnitName, NO_BOUND } from './mathjson.ts'

/** Names written in italics: variables, function parameters and the command's variable. */
export type Names = ReadonlySet<string>

/** The options math.js passes to a handler and on to every child it typesets. */
interface TexOptions {
  readonly parenthesis: 'keep' | 'auto'
  readonly handler: (node: MathNode, options: TexOptions) => string | undefined
}

// a unit is a name that is not one of `names`, so a variable or parameter named like a unit is not one
const isUnitSymbol = (node: MathNode, names: Names) =>
  isSymbolNode(node) && !names.has(node.name) && isUnitName(node.name, NO_BOUND)

const isSum = (node: MathNode) =>
  isOperatorNode(node) && (node.fn === 'add' || node.fn === 'subtract')

const isNumber = (node: MathNode) => isConstantNode(node) && typeof node.value === 'number'

// a parenthesis around a whole operand; a fraction or an exponent does not need one
const withoutParentheses = (node: MathNode): MathNode =>
  isParenthesisNode(node) ? withoutParentheses(node.content) : node

// a word as LaTeX: a letter stands alone, a longer word is \mathit, a Greek letter keeps its command
function wordTex(word: string): string {
  const plain = new SymbolNode(word).toTex().trim()
  // a name that is also a unit comes out as \mathrm{name}; unit names hold no _ or \, so the name inside is taken as it is
  const bare = plain.startsWith('\\mathrm{') ? plain.slice('\\mathrm{'.length, -1) : plain
  if (bare.startsWith('\\')) return bare
  return bare.length === 1 ? bare : `\\mathit{${bare}}`
}

// a subscript sits in its own braces, as in x_{1} or x_{\mathit{max}}
function nameTex(name: string): string {
  const underscore = name.indexOf('_')
  if (underscore <= 0 || underscore === name.length - 1) return wordTex(name)
  return `${wordTex(name.slice(0, underscore))}_{${wordTex(name.slice(underscore + 1))}}`
}

/** A name in `names` is italic, a multi-letter one as \mathit; a unit written with @ is upright without it. */
function symbolTex(node: SymbolNodeType, names: Names): string | undefined {
  if (node.name.startsWith(UNIT_MARK)) return `\\mathrm{${node.name.slice(UNIT_MARK.length)}}`
  const degrees = DEGREE_SYMBOLS.get(node.name)
  if (degrees !== undefined) return ` ${degrees}`
  if (!names.has(node.name)) return undefined
  // the space keeps a command before the symbol from running into its name
  return ` ${nameTex(node.name)}`
}

// the base of a power, so a unit or number raised to a power counts as the unit or number
const baseOf = (node: MathNode): MathNode =>
  isOperatorNode(node) && node.fn === 'pow' ? node.args[0] : node

// auto drops the brackets around a factor, so a bracket that a sum or a number runs into is put back
function needsBrackets(node: MathNode, separator: string, options: TexOptions): boolean {
  if (isSum(node)) return true
  if (options.parenthesis !== 'auto' || !isParenthesisNode(node)) return false
  return separator === '' || isSum(withoutParentheses(node))
}

/** A factor that needs brackets gets them, so its terms do not read as outside the product. */
function factorTex(node: MathNode, separator: string, options: TexOptions): string {
  const tex = node.toTex(options)
  return needsBrackets(node, separator, options) ? `\\left(${tex}\\right)` : tex
}

// a word would read as one with a number before it, so only a letter, such as x_1 or x, joins it, as in 2x
const isWordName = (node: MathNode) => isSymbolNode(node) && /^[A-Za-z]{2}/.test(node.name)

// a number joins the letter or bracket after it, as in 2x; a unit, a word or another factor takes a thin space
function separatorOf(left: MathNode, right: MathNode, names: Names): string {
  const factor = baseOf(right)
  const joins =
    isNumber(left) && !isNumber(factor) && !isUnitSymbol(factor, names) && !isWordName(factor)
  return joins ? '' : '\\,'
}

function productTex(operands: readonly MathNode[], names: Names, options: TexOptions): string {
  const [first, ...rest] = operands
  return rest.reduce(
    (tex, operand, index) => {
      const separator = separatorOf(operands[index], operand, names)
      return tex + separator + factorTex(operand, separator, options)
      // the first factor has no left neighbour, so nothing joins it
    },
    factorTex(first, '\\,', options),
  )
}

function fractionTex(operands: readonly MathNode[], options: TexOptions): string {
  const [numerator, denominator] = operands.map((arg) => withoutParentheses(arg).toTex(options))
  return `\\frac{${numerator}}{${denominator}}`
}

// the base keeps its brackets, and a bare sum, product or fraction is bracketed so it groups
function powerTex(operands: readonly MathNode[], options: TexOptions): string {
  const [base, exponent] = operands
  const baseTex = isOperatorNode(base)
    ? `\\left(${base.toTex(options)}\\right)`
    : base.toTex(options)
  return `{${baseTex}}^{${withoutParentheses(exponent).toTex(options)}}`
}

// a degree function is written as its radian function with the degree subscript; an inverse takes -1 as a power
const DEGREE_SUBSCRIPT: ReadonlyMap<string, string> = new Map([
  ['sin_deg', '\\sin_{\\mathrm{deg}}'],
  ['cos_deg', '\\cos_{\\mathrm{deg}}'],
  ['tan_deg', '\\tan_{\\mathrm{deg}}'],
  ['sec_deg', '\\sec_{\\mathrm{deg}}'],
  ['csc_deg', '\\csc_{\\mathrm{deg}}'],
  ['cot_deg', '\\cot_{\\mathrm{deg}}'],
  ['asin_deg', '\\sin^{-1}_{\\mathrm{deg}}'],
  ['acos_deg', '\\cos^{-1}_{\\mathrm{deg}}'],
  ['atan_deg', '\\tan^{-1}_{\\mathrm{deg}}'],
  ['asec_deg', '\\sec^{-1}_{\\mathrm{deg}}'],
  ['acsc_deg', '\\csc^{-1}_{\\mathrm{deg}}'],
  ['acot_deg', '\\cot^{-1}_{\\mathrm{deg}}'],
  ['atan2_deg', '\\mathrm{atan2}_{\\mathrm{deg}}'],
])

// a radian name pasted in degree mode is written as the radian function with the rad subscript
const DEGREE_TEX: ReadonlyMap<string, string> = new Map(
  [...DEGREE_SUBSCRIPT].flatMap(([name, tex]) => [
    [name, tex],
    [name.replace(/_deg$/, '_rad'), tex.replace('mathrm{deg}', 'mathrm{rad}')],
  ]),
)

// a degree name used as a value, or passed as a callback, is written as its name with the degree subscript
const DEGREE_SYMBOLS: ReadonlyMap<string, string> = new Map(
  [...DEGREE_SUBSCRIPT.keys()].map((name) => [
    name,
    `\\mathrm{${name.replace(/_deg$/, '')}}_{\\mathrm{deg}}`,
  ]),
)

const RAD_SUBSCRIPT = '_{\\mathrm{rad}}'

// a trigonometric call's head as Compute Engine writes it, bare, inverse or named, with the power it takes and any
// rad subscript already there; the call's brackets follow it
const CALL_HEAD =
  /\\(?:(?:mathrm|operatorname)\{)?(?:(?:arc)?(?:sin|cos|tan|sec|csc|cot)|atan2)(?![A-Za-z])\}?(?:\^(?:\{[^{}]*\}|\d))?(_\{\\mathrm\{rad\}\})?(?=\s*(?:\\left\(|\())/
// a callback's head is the bare name Compute Engine writes after the comma that passes it, as sin or asin in map(y, sin)
const CALLBACK_HEAD =
  /(?<=,\s*)(?:(?:arc|a)?(?:sin|cos|tan|sec|csc|cot)|atan2)(?![A-Za-z])(?=\s*(?:\\right)?\))/
const TRIG_HEAD = new RegExp(`${CALL_HEAD.source}|${CALLBACK_HEAD.source}`, 'g')

// a call's head gets the rad subscript after it; a callback's bare name is written as a function with it
const markedHead = (head: RegExpMatchArray, marked: boolean): string => {
  if (!head[0].startsWith('\\')) return marked ? `\\mathrm{${head[0]}}${RAD_SUBSCRIPT}` : head[0]
  return head[0] + (marked && head[1] === undefined ? RAD_SUBSCRIPT : '')
}

/**
 * `tex` with the rad subscript on each radian call's head, and each radian callback's name written as a function with
 * it. `marks` holds one flag per trigonometric head, calls and callbacks, in order; when the heads and flags do not
 * line up the tex is returned as it is, rather than marked at the wrong place.
 */
export function markRadianHeads(tex: string, marks: readonly boolean[]): string {
  const heads = [...tex.matchAll(TRIG_HEAD)]
  if (heads.length !== marks.length) return tex
  // from the last head back, so each head's position still holds when an earlier one is rewritten
  return heads.reduceRight((marked, head, index) => {
    const start = head.index
    return (
      marked.slice(0, start) + markedHead(head, marks[index]) + marked.slice(start + head[0].length)
    )
  }, tex)
}

function degreeCallTex(node: FunctionNode, options: TexOptions): string | undefined {
  const head = DEGREE_TEX.get(node.fn.name)
  if (head === undefined) return undefined
  const args = node.args.map((arg) => arg.toTex(options)).join(',\\,')
  return `${head}\\left(${args}\\right)`
}

function ownTex(node: MathNode, names: Names, options: TexOptions): string | undefined {
  if (isSymbolNode(node)) return symbolTex(node, names)
  if (isFunctionNode(node)) return degreeCallTex(node, options)
  if (!isOperatorNode(node)) return undefined
  if (node.fn === 'multiply' && node.implicit) return productTex(node.args, names, options)
  // auto already leaves out the brackets a fraction or power does not need
  if (options.parenthesis === 'auto') return undefined
  if (node.fn === 'divide') return fractionTex(node.args, options)
  if (node.fn === 'pow') return powerTex(node.args, options)
  return undefined
}

/**
 * A stored definition as LaTeX. Its expression is already expanded, so only a function's
 * parameters are bound; a name left in it is a variable, and a unit is written with @ or is a longer name.
 */
export function storedTex(name: string, expr: string): string {
  const node = parse(expr)
  if (isFunctionAssignmentNode(node)) return typeset(node, new Set(node.params))
  return `${name} = ${typeset(node, new Set())}`
}

/**
 * `node` as LaTeX for every input and result. Brackets the user typed stay, except around a
 * fraction's parts and a power's exponent; `auto` lets math.js drop the brackets it can spare.
 */
export function typeset(
  node: MathNode,
  names: Names,
  parenthesis: 'keep' | 'auto' = 'keep',
): string {
  const handler = (n: MathNode, options: TexOptions) => ownTex(n, names, options)
  return node.toTex({ parenthesis, handler })
}
