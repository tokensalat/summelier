import {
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
// a number or a name alone is what was typed, so there is nothing to show beside it
const BARE = /^\s*(?:\d[\d.]*(?:e[+-]?\d+)?|[A-Za-z_]\w*)\s*$/i

const NO_RESULT = { numeric: '', symbolic: '', symbolicTex: '' } as const

// ponytail: runs on the main thread, so a huge matrix or a long sum can stall typing; move it to a web worker if that shows up
/** What `input` shows while typed, or null when it is incomplete, changes nothing, or is not a value. */
export function preview(input: string, vars: Vars): Preview | null {
  if (!input.trim() || input.length > MAX_CHARS) return null
  if (HALF_EXPONENT.test(input) || BARE.test(input)) return null
  if (splitStatements(input).length !== 1) return null
  if (hasEquation(input) || RANDOM_CALL.test(input)) return typesetOnly(input)
  return valueOf(input, vars)
}

/** An equation or a random call is typeset but never solved or evaluated while typing. */
function typesetOnly(input: string): Preview | null {
  try {
    return { inputTex: typesetInput(input), ...NO_RESULT }
  } catch {
    return null // an incomplete input is not an error to show while typing
  }
}

/** The result of an expression, when it adds something to what was typed. */
function valueOf(input: string, vars: Vars): Preview | null {
  let result: Result
  try {
    result = calculate(input, vars)
  } catch {
    return null // an incomplete or invalid input is not an error to show while typing
  }
  if (isFunction(result.numeric) || isString(result.symbolic) || hasError(result)) return null
  const shown = result.numeric || result.symbolic
  if (squash(shown) === squash(input)) return null
  const { inputTex, numeric, symbolic, symbolicTex } = result
  return { inputTex, numeric, symbolic, symbolicTex }
}

// a bare function name evaluates to its source, which is not a value
const isFunction = (text: string) => text.startsWith('function ')
// a name that is not defined reads as a string, as in "sq"
const isString = (text: string) => text.startsWith('"')
// Compute Engine writes a failed step as Error(...): nothing to show
const hasError = (result: { numeric: string; symbolic: string }) =>
  result.numeric.includes('Error(') || result.symbolic.includes('Error(')
// `10 km/h` and `10km/h` say the same, so a result that differs only by spaces, * or brackets adds
// nothing; a unit not yet known comes back quoted, as in `60 * "mp"`, which also adds nothing
const squash = (text: string) => text.replace(/[\s*()"]/g, '')
