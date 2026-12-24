import { Unit } from 'mathjs'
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
// a name alone shows only a value it has: an unknown name has none
const BARE_NAME = /^\s*[A-Za-z_]\w*\s*$/
// a number and then a word, as in `60 k`: a unit or a name still being typed unless mathjs knows it
const WORD_AFTER_NUMBER = /\d\s+([A-Za-z_]\w*)\s*$/

const NO_RESULT = { numeric: '', symbolic: '', symbolicTex: '' } as const

// ponytail: runs on the main thread, so a huge matrix or a long sum can stall typing; move it to a web worker if that shows up
/** What `input` shows while typed, or null when it is incomplete, changes nothing, or is not a value. */
export function preview(input: string, vars: Vars): Preview | null {
  if (!input.trim() || input.length > MAX_CHARS) return null
  if (HALF_EXPONENT.test(input) || BARE_NUMBER.test(input)) return null
  if (splitStatements(input).length !== 1) return null
  if (hasEquation(input) || RANDOM_CALL.test(input)) return typesetOnly(input)
  return valueOf(input, vars)
}

/** An equation or a random call is typeset but never solved or evaluated while typing. */
function typesetOnly(input: string): Preview | null {
  try {
    return { inputTex: typesetWhileTyping(input), ...NO_RESULT }
  } catch {
    return null // an incomplete input is not an error to show while typing
  }
}

// an `=` still waiting for its right side typesets as if a value stood there, then shows an empty box
function typesetWhileTyping(input: string): string {
  const sides = input.split(EQ)
  const awaitingRight = sides.length === 2 && sides[0].trim() && !sides[1].trim()
  return awaitingRight ? typesetInput(`${input}0`).replace(/0$/, '\\square') : typesetInput(input)
}

/** The result of an expression: its value and exact form, or only its typeset input when the result repeats it. */
function valueOf(input: string, vars: Vars): Preview | null {
  let result: Result
  try {
    result = calculate(input, vars)
  } catch {
    return null // an incomplete or invalid input is not an error to show while typing
  }
  if (isFunction(result.numeric) || isString(result.symbolic) || hasError(result)) return null
  if (BARE_NAME.test(input) && !result.numeric) return null
  const { inputTex, numeric, symbolic, symbolicTex } = result
  if (!repeatsInput(input, result)) return { inputTex, numeric, symbolic, symbolicTex }
  return isUnfinishedWord(input) ? null : { inputTex, ...NO_RESULT }
}

const repeatsInput = (input: string, result: Result) =>
  squash(result.numeric || result.symbolic) === squash(input)

// `60 k` echoes as `60k`: a word mathjs does not know is a unit or name still being typed
const isUnfinishedWord = (input: string) => {
  const word = WORD_AFTER_NUMBER.exec(input)?.[1]
  return word !== undefined && !Unit.isValuelessUnit(word)
}

// a bare function name evaluates to its source, which is not a value
const isFunction = (text: string) => text.startsWith('function ')
// a name that is not defined reads as a string, as in "sq"
const isString = (text: string) => text.startsWith('"')
// Compute Engine writes a failed step as Error(...): nothing to show
const hasError = (result: { numeric: string; symbolic: string }) =>
  result.numeric.includes('Error(') || result.symbolic.includes('Error(')
// `10 km/h` and `10km/h` say the same, so a result that differs only by spaces, * or brackets repeats
// the input; a unit not yet known comes back quoted, as in `60 * "mp"`, and is caught by its word
const squash = (text: string) => text.replace(/[\s*()"]/g, '')
