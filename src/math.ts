import { all, create, type Unit as MathUnit } from 'mathjs'

/** Written before a single-letter unit name: `3 @m` is three metres, and a bare `m` is a variable. */
export const UNIT_MARK = '@'

// the app's own math.js, so the unit rules below reach every node and value it makes
const math = create(all)

export const {
  abs,
  ConstantNode,
  complex,
  equal,
  evaluate,
  FunctionNode,
  isArrayNode,
  isComplex,
  isConstantNode,
  isFunctionAssignmentNode,
  isFunctionNode,
  isMatrix,
  isOperatorNode,
  isParenthesisNode,
  isSymbolNode,
  isUnit,
  OperatorNode,
  ParenthesisNode,
  parse,
  subtract,
  SymbolNode,
  Unit,
  unit,
} = math

const isMathJsUnit = Unit.isValuelessUnit

// math.js reads a bare letter such as m (metre) or s (second) as a unit; here only @m and longer names are units
Unit.isValuelessUnit = (name: string) => name.length > 1 && isMathJsUnit(name)

// a name may start with @, so `@m` is one symbol
const isAlphaBefore = parse.isAlpha
parse.isAlpha = (c, cPrev, cNext) => c === UNIT_MARK || isAlphaBefore(c, cPrev, cNext)

// math.js has no value for `@m`: the metre is registered under that name
const singleLetterUnits = Object.fromEntries(
  [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ']
    .filter((letter) => isMathJsUnit(letter))
    .map((letter) => [UNIT_MARK + letter, unit(letter)]),
)
math.import(singleLetterUnits)

/** A single letter math.js knows as a unit: m, s, h, g and the like. */
export const isSingleLetterUnit = (name: string): boolean => name.length === 1 && isMathJsUnit(name)

/** The unit a symbol names: `@m` is the metre; a longer unit name such as cm is its own unit; a bare single letter is a variable. */
export function unitNameOf(name: string): string | undefined {
  if (name.startsWith(UNIT_MARK)) {
    const letter = name.slice(UNIT_MARK.length)
    return isSingleLetterUnit(letter) ? letter : undefined
  }
  return Unit.isValuelessUnit(name) ? name : undefined
}

const BARE_LETTER = /(?<![\w@.])[A-Za-z](?!\w)/g

/** Significant digits a math.js result is written with, so float noise past them is not shown. */
export const RESULT_DIGITS = 14

/** A unit as text that reads back as the same unit: its single letters carry @. */
export function formatUnit(value: MathUnit): string {
  return value
    .format({ precision: RESULT_DIGITS })
    .replace(BARE_LETTER, (letter) => (isSingleLetterUnit(letter) ? UNIT_MARK + letter : letter))
}

/** The decimal exponent of a finite, nonzero number's shortest text, as in 1.5e+20 having 20. */
const exponentOf = (value: number): number => Number(Math.abs(value).toExponential().split('e')[1])

/**
 * `value` with `digits` significant digits. An integer within the safe range is exact, so it is kept;
 * a value with more integer digits than `digits` keeps its magnitude, so it is rounded in exponent form.
 */
export function roundNumber(value: number, digits: number): number {
  if (!Number.isFinite(value) || Number.isSafeInteger(value)) return value
  return Number(
    exponentOf(value) >= digits - 1 ? value.toExponential(digits - 1) : value.toPrecision(digits),
  )
}

/**
 * A number as text with `digits` significant digits and no trailing zeros. A rounded value whose text
 * would read as a whole number is written in exponent form, so the cut digits are not hidden.
 */
export function numberText(value: number, digits: number): string {
  const rounded = roundNumber(value, digits)
  if (rounded === value || exponentOf(rounded) < digits - 1) return String(rounded)
  return rounded.toExponential()
}

/** Each part rounded on its own, so a small imaginary part is not lost beside a large real one. */
const complexText = (value: { readonly re: number; readonly im: number }): string =>
  complex(roundNumber(value.re, RESULT_DIGITS), roundNumber(value.im, RESULT_DIGITS)).toString()

const scalarText = (value: unknown): string => {
  if (isUnit(value)) return formatUnit(value)
  if (isComplex(value)) return complexText(value)
  if (typeof value === 'number') return numberText(value, RESULT_DIGITS)
  return String(value)
}

/** A matrix, or a list nested in one, with each row in brackets as math.js writes it. */
const bracketed = (value: unknown): string =>
  Array.isArray(value) ? `[${value.map(bracketed).join(', ')}]` : scalarText(value)

/**
 * A value as text, with units keeping their @ wherever they sit. A matrix is bracketed; a plain list
 * joins its items with commas, as String does, so a list that math.js cannot read back stays so.
 * Numbers are written to RESULT_DIGITS significant digits, so float noise is not shown.
 */
export function formatValue(value: unknown): string {
  if (isMatrix(value)) return bracketed(value.toArray())
  if (Array.isArray(value)) return value.map(formatValue).join(',')
  return scalarText(value)
}
