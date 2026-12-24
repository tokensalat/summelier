import {
  EQ,
  calculate,
  hasEquation,
  splitStatements,
  typesetInput,
  type Entry,
  type Result,
  type Vars,
} from './engine.ts'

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

// a name no one types, so math.js typesets it as a symbol and it is then replaced by an empty box
const BOX = 'placeholderbox'
// each repair adds one box or pads one matrix row, so a few cover any input that is only incomplete
const MAX_REPAIRS = 3
const CLOSER: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}' }
// a bracket closed right after one of these is empty, so it gets a box inside
const AWAITING_OPERAND = /[([{,;]\s*$/
// math.js counts a matrix row that is short of columns as `(row !== columns)`
const SHORT_ROW = /dimensions mismatch \((\d+) !== (\d+)\)/

const NO_RESULT = { numeric: '', symbolic: '', symbolicTex: '' } as const

// ponytail: runs on the main thread, so a huge matrix or a long sum can stall typing; move it to a web worker if that shows up
/** What `input` shows while typed, or null when it has no typeset form, is a half-typed exponent, or has several statements. */
export function preview(input: string, vars: Vars): Preview | null {
  if (input.length > MAX_CHARS || !HAS_LETTER_OR_DIGIT.test(input)) return null
  if (HALF_EXPONENT.test(input)) return null
  if (splitStatements(input).length !== 1) return null
  const inputTex = typesetCompleted(input)
  if (inputTex === null) return null
  if (hasEquation(input) || RANDOM_CALL.test(input)) return { inputTex, ...NO_RESULT }
  return { inputTex, ...valueOf(input, vars) }
}

/** The tex of `input` with an empty box where something is missing, or null when it cannot be typeset even so. */
function typesetCompleted(input: string): string | null {
  let text = closeBrackets(fillEmptySides(input))
  for (let repairs = 0; repairs <= MAX_REPAIRS; repairs++) {
    try {
      return typesetInput(text).replace(new RegExp(`\\s*${BOX}`, 'g'), ' \\square')
    } catch (error) {
      const repaired = repair(text, error)
      if (repaired === null) return null
      text = repaired
    }
  }
  return null
}

// `a=` and `= 4` typeset with the empty side as a box, so the input reads as it will be finished
function fillEmptySides(input: string): string {
  const sides = input.split(EQ)
  if (sides.length !== 2) return input
  return sides.map((side) => (side.trim() ? side : ` ${BOX} `)).join('=')
}

/** Closes the brackets still open, innermost first, with a box before them when they are empty. */
function closeBrackets(input: string): string {
  const owed: string[] = []
  for (const c of input) {
    if (CLOSER[c]) owed.push(CLOSER[c])
    else if (')]}'.includes(c)) owed.pop()
  }
  const closers = owed.reverse().join('')
  if (!closers) return input
  return AWAITING_OPERAND.test(input) ? `${input} ${BOX} ${closers}` : input + closers
}

/** The input with one more box where math.js found something missing, or null when there is no place for one. */
function repair(text: string, error: unknown): string | null {
  const short = SHORT_ROW.exec((error as Error).message)
  if (short) return padRow(text, Number(short[2]) - Number(short[1]))
  const pos = (error as { pos?: number }).pos
  return typeof pos === 'number' ? `${text.slice(0, pos)} ${BOX} ${text.slice(pos)}` : null
}

// the last row of `[1,2;` gets a box for each column it is short of, before its closing bracket
function padRow(text: string, missing: number): string | null {
  if (missing <= 0) return null
  const close = text.lastIndexOf(']')
  return text.slice(0, close) + `, ${BOX}`.repeat(missing) + text.slice(close)
}

/** The value of a complete input, or nothing when it has no value of its own to show beside its typeset input. */
function valueOf(input: string, vars: Vars): Omit<Preview, 'inputTex'> {
  let result: Result
  try {
    result = calculate(input, vars)
  } catch {
    return NO_RESULT // an incomplete or invalid input is not an error to show while typing
  }
  if (isFunction(result.numeric) || isString(result.symbolic) || hasError(result)) return NO_RESULT
  if (BARE_NUMBER.test(input) || repeatsInput(input, result)) return NO_RESULT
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
