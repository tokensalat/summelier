import type { Vars } from './engine.ts'
import { maskOperands } from './cas.ts'
import { impliedProductEdits } from './implicitProduct.ts'

/** The typed input as the calculator reads it, and a way to map its positions back to the typed text. */
export interface TypedText {
  readonly text: string
  /** Maps a 0-based position in `text` to the same spot in the typed input. */
  readonly inputPos: (pos: number) => number
}

export interface Edit {
  readonly start: number
  readonly end: number
  readonly text: string
}

interface Placed {
  readonly start: number
  readonly end: number
  readonly textStart: number
  readonly textEnd: number
}

// groups: 1 the literal N of `N% off`, with any exponent, 2 a percent word with no operand after it.
// The lookbehinds keep a match from starting inside a number, such as the 2 of 1e-2. The `(?<!\s)`
// before a leading space run means each run is scanned once, not once per space, so long runs stay linear.
const PERCENT_WORDS =
  /(?<![\w.])(?<!\d[eE][+-])((?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)\s*%\s*off\b\s*(?=[\w@.[(+-])|(?<!\s)\s*%\s*of\b\s*(?=[\w@.[(+-])|(?<!\s)\s*%\s*(of|off)\b(?!\s*[\w@.[(+-])/g

// The start of an exponent: `^` with an optional sign. The sign stays outside the wrap, so `2^-10%` is 2^-(10/100).
// Written as one run of `\s*`, not two, so a long run of spaces stays linear.
const EXPONENT_START = /\^\s*(?:[+-]\s*)?/g
const NUMBER_ATOM = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y
const NAME_ATOM = /[A-Za-z_]\w*/y
const CALL_OPEN = /\s*\(/y
const FACTORIAL = /\s*!/y
const BARE_PERCENT = /\s*%(?!\s*[\w@.[(+-])/y

// A unary sign starts an operand: at the start of the input, or after one of these with optional spaces.
const OPERAND_START = /(?:^|[([,;{<>:=^*/+-]|\b(?:of|off|mod))\s*$/

/** The sign in front of a number when it is unary, so it belongs to that number; undefined for a binary sign. */
function unarySign(
  input: string,
  numberStart: number,
): { readonly start: number; readonly symbol: string } | undefined {
  const sign = /[+-]\s*$/.exec(input.slice(0, numberStart))
  if (sign === null || !OPERAND_START.test(input.slice(0, sign.index))) return undefined
  return { start: sign.index, symbol: sign[0][0] }
}

/** `N% off`: a unary sign in front of N is part of the discount, so `-20% off 100` is 120. */
function discountEdit(
  input: string,
  found: { readonly start: number; readonly end: number; readonly literal: string },
): Edit {
  const sign = unarySign(input, found.start)
  if (sign === undefined)
    return { start: found.start, end: found.end, text: `(1 - ${found.literal}/100) * ` }
  return {
    start: sign.start,
    end: found.end,
    text: `(1 - (${sign.symbol}${found.literal})/100) * `,
  }
}

/** A defined `of` or `off` followed by a sign or a bracket is a name in a sum or a call, so it is no percent word. */
function isDefinedName(vars: Vars, name: string, input: string, end: number): boolean {
  return Object.hasOwn(vars, name) && /[+(-]/.test(input.charAt(end))
}

/** The edit that reads one percent word match, or none when the name is a variable, not a percent word. */
function editFor(match: RegExpExecArray, vars: Vars): Edit | undefined {
  const [whole, literal, bare] = match
  const start = match.index
  const end = start + whole.length
  if (literal !== undefined) {
    if (isDefinedName(vars, 'off', match.input, end)) return undefined
    return discountEdit(match.input, { start, end, literal })
  }

  if (bare === undefined) {
    if (isDefinedName(vars, 'of', match.input, end)) return undefined
    return { start, end, text: '/100 * ' }
  }
  if (Object.hasOwn(vars, bare)) return undefined
  throw Object.assign(new Error(`A percent needs a number after ${bare}`), {
    hint: `Write the amount after ${bare}, e.g. 20% ${bare} 80.`,
    pos: start + whole.indexOf('%'),
  })
}

/**
 * Reads `X% of Y` as `X/100 * Y` and `N% off Y` as `(1 - N/100) * Y`. Only typed input goes through
 * it: stored, ans and readback text never has a percent word read again. Comments and strings are
 * masked first, so a percent word there is left alone; the masked text keeps the input's positions.
 */
export function typedText(input: string, vars: Vars): TypedText {
  // a product's `*` never lands in a percent word: only of and off end one, and neither is a product name
  const products = impliedProductEdits(input, vars)
  const edits = [
    ...percentEdits(input, vars),
    ...exponentPercentEdits(input, products),
    ...products,
  ]
  return applyEdits(
    input,
    edits.sort((a, b) => a.start - b.start),
  )
}

/** The text of a match of a sticky pattern at `pos`, or undefined when it does not match there. */
function stickyAt(pattern: RegExp, text: string, pos: number): string | undefined {
  pattern.lastIndex = pos
  return pattern.exec(text)?.[0]
}

/** The masked text of one input, with each bracket's closing position found once, in a single pass. */
interface OperandScan {
  readonly text: string
  /** The positions of the `(` that a product `*` already marks, so a name before one is a value. */
  readonly productOpens: ReadonlySet<number>
  /** Each open bracket's position mapped to the position after the bracket that closes it. */
  readonly closes: ReadonlyMap<number, number>
}

function closingPositions(text: string): ReadonlyMap<number, number> {
  const closes = new Map<number, number>()
  const opens: number[] = []
  for (let pos = 0; pos < text.length; pos++) {
    if (text[pos] === '(') opens.push(pos)
    else if (text[pos] === ')') {
      const open = opens.pop()
      if (open !== undefined) closes.set(open, pos + 1)
    }
  }
  return closes
}

/** The position after the name's call bracket, or after the name when no call follows it. */
function nameEndOf(scan: OperandScan, nameEnd: number): number | undefined {
  const call = stickyAt(CALL_OPEN, scan.text, nameEnd)
  if (call === undefined) return nameEnd
  const open = nameEnd + call.length - 1
  if (scan.productOpens.has(open)) return nameEnd
  return scan.closes.get(open)
}

function bareOperandEnd(scan: OperandScan, pos: number): number | undefined {
  if (scan.text[pos] === '(') return scan.closes.get(pos)
  const number = stickyAt(NUMBER_ATOM, scan.text, pos)
  if (number !== undefined) return pos + number.length
  const name = stickyAt(NAME_ATOM, scan.text, pos)
  if (name === undefined) return undefined
  return nameEndOf(scan, pos + name.length)
}

/** The position after the operand at `pos`: a number, a bracket, or a name with its call; factorials follow. */
function exponentOperandEnd(scan: OperandScan, pos: number): number | undefined {
  const bareEnd = bareOperandEnd(scan, pos)
  if (bareEnd === undefined) return undefined
  return factorialsEnd(scan.text, bareEnd)
}

function factorialsEnd(text: string, pos: number): number {
  let end = pos
  let factorial = stickyAt(FACTORIAL, text, end)
  while (factorial !== undefined) {
    end += factorial.length
    factorial = stickyAt(FACTORIAL, text, end)
  }
  return end
}

/**
 * A bare percent after an exponent binds to the operand it follows: mathjs reads `2^10%` as (2^10)%. The fix is
 * two small edits, a `(` before the operand and `/100)` in place of the spaces and `%` after it, so an edit inside
 * the operand, such as a nested percent or a product `*`, never overlaps them. A `%` followed by an operand is a
 * modulo.
 */
function exponentPercentEdits(input: string, products: readonly Edit[]): Edit[] {
  const masked = maskOperands(input)
  const scan: OperandScan = {
    text: masked,
    productOpens: new Set(products.map((edit) => edit.start)),
    closes: closingPositions(masked),
  }
  return [...masked.matchAll(EXPONENT_START)].flatMap((match) => {
    const operandStart = match.index + match[0].length
    const operandEnd = exponentOperandEnd(scan, operandStart)
    if (operandEnd === undefined) return []
    const percent = stickyAt(BARE_PERCENT, masked, operandEnd)
    if (percent === undefined) return []
    return [
      { start: operandStart, end: operandStart, text: '(' },
      {
        start: operandEnd,
        end: operandEnd + percent.length,
        text: `${trailingZero(input.slice(operandStart, operandEnd))}/100)`,
      },
    ]
  })
}

/** A `0` for an operand ending in a point, so `10.` reads as `10.0` before the `/`, which the engine needs. */
function trailingZero(operand: string): string {
  return operand.endsWith('.') ? '0' : ''
}

function percentEdits(input: string, vars: Vars): Edit[] {
  return [...maskOperands(input).matchAll(PERCENT_WORDS)].flatMap((match) => {
    const edit = editFor(match, vars)
    return edit ? [edit] : []
  })
}

/** `input` with each edit made, and a map of positions in the result back to `input`. Edits are in input order. */
export function applyEdits(input: string, edits: readonly Edit[]): TypedText {
  const placed: Placed[] = []
  let text = ''
  let copied = 0
  for (const edit of edits) {
    text += input.slice(copied, edit.start)
    const textStart = text.length
    text += edit.text
    placed.push({ start: edit.start, end: edit.end, textStart, textEnd: text.length })
    copied = edit.end
  }
  text += input.slice(copied)
  return { text, inputPos: (pos) => mapBack(placed, pos) }
}

function mapBack(placed: readonly Placed[], pos: number): number {
  let shift = 0
  for (const edit of placed) {
    if (pos < edit.textStart) break
    if (pos < edit.textEnd) return edit.start
    shift = edit.end - edit.textEnd
  }
  return pos + shift
}
