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

/** A unit as text that reads back as the same unit: its single letters carry @. */
export function formatUnit(value: MathUnit): string {
  return value
    .format({ precision: 14 })
    .replace(BARE_LETTER, (letter) => (isSingleLetterUnit(letter) ? UNIT_MARK + letter : letter))
}

const scalarText = (value: unknown): string => (isUnit(value) ? formatUnit(value) : String(value))

/** A matrix, or a list nested in one, with each row in brackets as math.js writes it. */
const bracketed = (value: unknown): string =>
  Array.isArray(value) ? `[${value.map(bracketed).join(', ')}]` : scalarText(value)

/**
 * A value as text, with units keeping their @ wherever they sit. A matrix is bracketed; a plain list
 * joins its items with commas, as String does, so a list that math.js cannot read back stays so.
 */
export function formatValue(value: unknown): string {
  if (isMatrix(value)) return bracketed(value.toArray())
  if (Array.isArray(value)) return value.map(formatValue).join(',')
  return scalarText(value)
}
