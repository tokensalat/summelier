import { maskComments } from './cas.ts'
import {
  calculate,
  commandIn,
  isEquationOrSet,
  splitAtEquals,
  splitStatements,
  typesetInput,
  type Entry,
  type Result,
  type Vars,
} from './engine.ts'
import { parsesTex } from './tex.ts'
import type { Angle } from './degrees.ts'

/** What the input shows while typed, as a history entry does: its typeset input, and its result when it has one. */
export type Preview = Pick<Entry, 'inputTex' | 'numeric' | 'symbolic' | 'symbolicTex'>

// longer inputs are not worth the work while typing, and a long one is rarely a half-typed value
const MAX_CHARS = 200

// `2e` on its way to `2e3` reads as 2 times Euler's number, which is not what is being typed
const HALF_EXPONENT = /\d\.?[eE][+-]?$/
// a random draw differs on every preview, so the input is typeset but no value is shown
const RANDOM_CALL = /\b(random|randomInt|pickRandom)\s*\(/
// a number alone is what was typed, so there is nothing to show beside it
const BARE_NUMBER = /^\s*\d[\d.]*(?:e[+-]?\d+)?\s*$/i
// a bracket, operator or comma alone is not yet anything to typeset
const HAS_LETTER_OR_DIGIT = /[\p{L}\d]/u

// the start of the name of a box: math.js typesets it as a symbol, which is then replaced by an empty box
const BOX = 'placeholderbox'
// each repair adds one box or pads one matrix row, so a few cover any input that is only incomplete
const MAX_REPAIRS = 3
// a deeper unclosed input is not closed, since each level makes the typesetting slower
const MAX_AUTO_CLOSED = 8
const CLOSER: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}' }
// a quote after one of these is math.js's transpose, as in `A'`, not the start of a string
const VALUE_END = /[\w)\]}']/
// a bracket closed right after one of these has nothing after it, so it gets a box inside
const AWAITING_OPERAND = /[([{,;+\-*/^%]\s*$/
// math.js counts a matrix row that is short of columns as `(row !== columns)`
const SHORT_ROW = /dimensions mismatch \((\d+) !== (\d+)\)/
// only a missing operand is repaired: a stray part, as in `1 000`, is what was typed and stays as it is
const MISSING_OPERAND = /^(Value expected|Unexpected end of expression)/

const NO_RESULT = { numeric: '', symbolic: '', symbolicTex: '' } as const

interface Completion {
  tex: string
  /** true when boxes or closing brackets were added, so the typeset input is not exactly what was typed */
  completed: boolean
}

// ponytail: runs on the main thread, so a huge matrix or a long sum can stall typing; move it to a web worker if that shows up
/** What `input` shows while typed, or null when it has no typeset form, is a half-typed exponent, or has several statements. */
export function preview(input: string, vars: Vars, angle: Angle = 'rad'): Preview | null {
  // a comment is neither typeset nor read, so what is shown is worked out from the code alone
  const code = maskComments(input)
  if (input.length > MAX_CHARS || !HAS_LETTER_OR_DIGIT.test(code)) return null
  if (HALF_EXPONENT.test(code.trimEnd())) return null
  if (splitStatements(input).length !== 1) return null
  const completion = typesetCompleted(code, vars, angle)
  // KaTeX draws what it cannot parse in red, so only tex it parses is shown
  if (completion === null || !parsesTex(completion.tex)) return null
  const { tex: inputTex, completed } = completion
  if (completed || isEquationOrSet(input) || RANDOM_CALL.test(code) || commandIn(input, vars))
    return { inputTex, ...NO_RESULT }
  return { inputTex, ...valueOf(input, vars, angle) }
}

/**
 * True when `text` is an edit of `made`, a prefix of it or extended from it, within the length limit.
 * A preview that cannot be made of `text` keeps the shown one only then.
 */
export function isEditOf(made: string, text: string): boolean {
  return text.length <= MAX_CHARS && (text.startsWith(made) || made.startsWith(text))
}

// a name the input does not contain, so only the boxes added here are replaced, never a name typed
function boxName(input: string): string {
  let name = BOX
  while (input.includes(name)) name += 'x'
  return name
}

/** The tex of `input` with an empty box where something is missing, or null when it cannot be typeset even so. */
function typesetCompleted(input: string, vars: Vars, angle: Angle): Completion | null {
  const box = boxName(input)
  let text = closeBrackets(fillEmptySides(input, box), box)
  for (let repairs = 0; repairs <= MAX_REPAIRS; repairs++) {
    try {
      // the box is a name, so it may come italic as \mathit{box}, and is replaced either way
      const tex = typesetInput(text, vars, angle).replace(
        new RegExp(`\\s*(?:\\\\mathit\\{${box}\\}|${box})`, 'g'),
        ' \\square',
      )
      return { tex, completed: text !== input }
    } catch (error) {
      const repaired = repair(text, error, box)
      if (repaired === null) return null
      text = repaired
    }
  }
  return null
}

// `a=` and `= 4` typeset with the empty side as a box, so the input reads as it will be finished
function fillEmptySides(input: string, box: string): string {
  const sides = splitAtEquals(input)
  if (sides.length !== 2) return input
  return sides.map((side) => (maskComments(side).trim() ? side : ` ${box} `)).join('=')
}

/** The closers the brackets of `input` still owe, innermost first; a bracket inside a string does not count. */
export function owedClosers(input: string): string[] {
  const owed: string[] = []
  let quote: string | undefined
  // the last character outside a string, which says whether a quote opens a string or is transpose
  let previous = ''
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if (quote !== undefined) {
      if (c === '\\') i++
      else if (c === quote) {
        quote = undefined
        previous = c
      }
    } else if (c === '"' || (c === "'" && !VALUE_END.test(previous))) {
      quote = c
    } else {
      if (CLOSER[c]) owed.push(CLOSER[c])
      else if (')]}'.includes(c)) owed.pop()
      if (c.trim()) previous = c
    }
  }
  return owed
}

/** Closes the brackets still open, innermost first, with a box before them when they are empty. */
function closeBrackets(input: string, box: string): string {
  const owed = owedClosers(input)
  if (owed.length > MAX_AUTO_CLOSED) return input
  const closers = owed.reverse().join('')
  if (!closers) return input
  return AWAITING_OPERAND.test(input) ? `${input} ${box} ${closers}` : input + closers
}

/** The input with one more box where math.js found an operand missing, or null when there is no such place. */
function repair(text: string, error: unknown, box: string): string | null {
  const message = (error as Error).message
  const short = SHORT_ROW.exec(message)
  if (short) return padRow(text, Number(short[2]) - Number(short[1]), box)
  const pos = (error as { pos?: number }).pos
  if (!MISSING_OPERAND.test(message) || typeof pos !== 'number') return null
  return `${text.slice(0, pos)} ${box} ${text.slice(pos)}`
}

// the last row of `[1,2;` gets a box for each column it is short of, before its closing bracket
function padRow(text: string, missing: number, box: string): string | null {
  if (missing <= 0) return null
  const close = text.lastIndexOf(']')
  return text.slice(0, close) + `, ${box}`.repeat(missing) + text.slice(close)
}

/** The value of a complete input, or nothing when it has no value of its own to show beside its typeset input. */
function valueOf(input: string, vars: Vars, angle: Angle): Omit<Preview, 'inputTex'> {
  let result: Result
  try {
    result = calculate(input, vars, false, angle)
  } catch {
    return NO_RESULT // an incomplete or invalid input is not an error to show while typing
  }
  if (isFunction(result.numeric) || isString(result.symbolic) || hasError(result)) return NO_RESULT
  const code = maskComments(input)
  if (BARE_NUMBER.test(code) || repeatsInput(code, result)) return NO_RESULT
  if (!parsesTex(result.symbolicTex)) return NO_RESULT
  const { numeric, symbolic, symbolicTex } = result
  return { numeric, symbolic, symbolicTex }
}

const repeatsInput = (input: string, result: Result) =>
  squash(result.numeric || result.symbolic) === squash(input)

// a bare function name evaluates to its source, which is not a value
const isFunction = (text: string) => text.startsWith('function ')
// a name that is not defined reads as a string, as in "sq"
const isString = (text: string) => text.startsWith('"')
// Compute Engine writes a failed step as Error(...): nothing to show
const hasError = (result: { numeric: string; symbolic: string }) =>
  result.numeric.includes('Error(') || result.symbolic.includes('Error(')
// `10 km/h` and `10km/h` say the same, so a result that differs only by spaces, * or brackets repeats
// the input; a unit not yet known comes back quoted, as in `60 * "mp"`, and so repeats too
const squash = (text: string) => text.replace(/[\s*()"]/g, '')
