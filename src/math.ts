import {
  all,
  create,
  parseDependencies,
  type BigNumber,
  type Fraction,
  type MathCollection,
  type MathType,
  type Unit as MathUnit,
} from 'mathjs'

/** Written before a single-letter unit name: `3 @m` is three metres, and a bare `m` is a variable. */
export const UNIT_MARK = '@'

// the app's own math.js, so the unit rules below reach every node and value it makes
const math = create(all)
const typed = math.typed

export const {
  abs,
  acos,
  acot,
  acsc,
  asec,
  asin,
  atan,
  atan2,
  bignumber,
  ConstantNode,
  complex,
  cos,
  divide,
  equal,
  evaluate,
  FunctionNode,
  fraction,
  isAccessorNode,
  isArrayNode,
  isBigNumber,
  isComplex,
  isConstantNode,
  isFunctionAssignmentNode,
  isFraction,
  isFunctionNode,
  isMatrix,
  isOperatorNode,
  isParenthesisNode,
  isSymbolNode,
  isUnit,
  multiply,
  OperatorNode,
  ParenthesisNode,
  parse,
  sin,
  subtract,
  SymbolNode,
  tan,
  Unit,
  unit,
} = math

const isMathJsUnit = Unit.isValuelessUnit

// math.js reads a bare letter such as m (metre) or s (second) as a unit; here only @m and longer names are units
Unit.isValuelessUnit = (name: string) => name.length > 1 && isMathJsUnit(name)

// a name may start with @, so `@m` is one symbol
const isAlphaBefore = parse.isAlpha
parse.isAlpha = (c, cPrev, cNext) => c === UNIT_MARK || isAlphaBefore(c, cPrev, cNext)

// a second parser whose number literals are BigNumbers, which keep every digit typed (a double would round them);
// it reads the same grammar, so a text that parses here parses to the same tree
export const parseExactly = create({ parseDependencies }, { number: 'BigNumber' }).parse
parseExactly.isAlpha = parse.isAlpha

// math.js has no value for `@m`: the metre is registered under that name
const singleLetterUnits = Object.fromEntries(
  [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ']
    .filter((letter) => isMathJsUnit(letter))
    .map((letter) => [UNIT_MARK + letter, unit(letter)]),
)
math.import(singleLetterUnits)

// math.js types each function for one kind of number at a time; these take any of them, as the functions do at run time
type Widened = (...args: MathType[]) => MathType
const widen = (fn: unknown): Widened => fn as Widened // the functions are typed narrowly; the call sites check nothing more

// a plain number is degrees; an angle unit is already an angle, so it is taken as it is
const DEGREE = Math.PI / 180
const multiplyBy = widen(multiply)
const angleOf = (value: MathType): MathType => (isUnit(value) ? value : multiplyBy(value, DEGREE))
const degreesOf = (radians: MathType): MathType => multiplyBy(radians, 1 / DEGREE)

// the degree versions of math.js's trigonometry: what the calculator's degree mode types as. Typed, so a wrong
// number of arguments is refused as math.js refuses it for the radian functions
const sinOf = widen(sin)
const cosOf = widen(cos)
const tanOf = widen(tan)
const dividedBy = widen(divide)
const degreeFunctions = {
  sin_deg: typed('sin_deg', { any: (x: MathType) => sinOf(angleOf(x)) }),
  cos_deg: typed('cos_deg', { any: (x: MathType) => cosOf(angleOf(x)) }),
  tan_deg: typed('tan_deg', { any: (x: MathType) => tanOf(angleOf(x)) }),
  sec_deg: typed('sec_deg', { any: (x: MathType) => dividedBy(1, cosOf(angleOf(x))) }),
  csc_deg: typed('csc_deg', { any: (x: MathType) => dividedBy(1, sinOf(angleOf(x))) }),
  cot_deg: typed('cot_deg', { any: (x: MathType) => dividedBy(1, tanOf(angleOf(x))) }),
  asin_deg: typed('asin_deg', { any: (x: MathType) => degreesOf(widen(asin)(x)) }),
  acos_deg: typed('acos_deg', { any: (x: MathType) => degreesOf(widen(acos)(x)) }),
  atan_deg: typed('atan_deg', { any: (x: MathType) => degreesOf(widen(atan)(x)) }),
  asec_deg: typed('asec_deg', { any: (x: MathType) => degreesOf(widen(asec)(x)) }),
  acsc_deg: typed('acsc_deg', { any: (x: MathType) => degreesOf(widen(acsc)(x)) }),
  acot_deg: typed('acot_deg', { any: (x: MathType) => degreesOf(widen(acot)(x)) }),
  atan2_deg: typed('atan2_deg', {
    'any, any': (y: MathType, x: MathType) => degreesOf(widen(atan2)(y, x)),
  }),
}
math.import(degreeFunctions, { override: false })

// math.js has no ln: it is log, read with a base as log is. Only the numbers log takes are typed here, so a list
// or a unit given to ln is refused with ln's own name, not log's
const logOf = widen(math.log)
const LOG_OPERAND = 'number | BigNumber | Complex | Fraction'
math.import(
  {
    ln: typed('ln', {
      [LOG_OPERAND]: (x: MathType) => logOf(x),
      [`${LOG_OPERAND}, ${LOG_OPERAND}`]: (x: MathType, base: MathType) => logOf(x, base),
    }),
  },
  { override: false },
)

// math.js calls 2.5 prime, and tests a whole number past 2^53 as the double it rounds to; a number with a fraction is
// not prime, and a whole number that large is refused rather than answered from its rounded value
const isPrimeOriginal = widen(math.isPrime)
const isIntegerOf = widen(math.isInteger)
// math.map types its callback to return a math value, which a boolean is at run time but not in the types
const mapFlagsOf = math.map as unknown as (
  values: MathCollection,
  callback: (value: MathType) => boolean,
) => MathCollection
const primeTest = (value: MathType): boolean => {
  const integer: unknown = isIntegerOf(value)
  if (integer !== true) return false
  if (Math.abs(Number(value)) > Number.MAX_SAFE_INTEGER)
    throw new Error('isPrime needs a whole number below 2^53')
  const prime: unknown = isPrimeOriginal(value)
  return prime === true
}
math.import(
  {
    isPrime: typed('isPrime', {
      'number | BigNumber': primeTest,
      'Array | Matrix': (values: MathCollection) => mapFlagsOf(values, primeTest),
    }),
  },
  { override: true },
)

/** A generator of numbers in [0, 1) from a seed (mulberry32): the same seed always gives the same sequence. */
const seededRandom = (seed: number): (() => number) => {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

const EIGS_SEED = 0x5eed

// math.js starts eigs' inverse iteration from Math.random vectors, so a non-symmetric matrix's eigenvector
// changed sign or basis between reads. Each call draws from the same seed, and Math.random is put back after it.
const eigsOriginal = math.eigs as unknown as (...args: unknown[]) => unknown
const eigsWithFixedSeed = (...args: unknown[]): unknown => {
  const originalRandom = Math.random
  Math.random = seededRandom(EIGS_SEED)
  try {
    return eigsOriginal(...args)
  } finally {
    Math.random = originalRandom
  }
}
math.import({ eigs: eigsWithFixedSeed }, { override: true })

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

/** The ratio of a whole fraction at the start of a unit's text, as in `2/1` of `2/1 cm`. */
const WHOLE_RATIO = /^(-?\d+)\/1(?!\d)/

/** Significant digits a math.js result is written with, so float noise past them is not shown. */
export const RESULT_DIGITS = 14

/** A unit as text that reads back as the same unit: its single letters carry @. */
export function formatUnit(value: MathUnit): string {
  return value
    .format({ precision: RESULT_DIGITS })
    .replace(WHOLE_RATIO, '$1')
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

/** A BigNumber rounded to RESULT_DIGITS significant digits, in exponent form when its whole part is that long. */
const roundedText = (value: BigNumber): string => {
  const rounded = value.toSignificantDigits(RESULT_DIGITS)
  return rounded.isInteger() && rounded.e >= RESULT_DIGITS - 1
    ? rounded.toExponential()
    : rounded.toString()
}

/** A BigNumber kept exact when whole, else rounded as a number is, so its cut digits are not hidden. */
const bigNumberText = (value: BigNumber): string =>
  value.isInteger() ? String(value) : roundedText(value)

const signedDigits = (value: Fraction): string => `${value.s < 0 ? '-' : ''}${value.n}`

/**
 * An exact rational as numeric text, as a number shows it: a whole number within the safe range is kept, and any
 * other value is rounded to RESULT_DIGITS significant digits.
 */
export function exactNumericText(value: Fraction): string {
  const quotient = bignumber(signedDigits(value)).div(value.d.toString())
  return quotient.isInteger() && quotient.abs().lte(Number.MAX_SAFE_INTEGER)
    ? quotient.toFixed()
    : roundedText(quotient)
}

/** The digits of n / d when d has no prime factor but 2 and 5, so the value ends; else undefined. */
function terminatingDigits(numerator: bigint, denominator: bigint): string | undefined {
  let rest = denominator
  let twos = 0
  let fives = 0
  while (rest % 2n === 0n) {
    rest /= 2n
    twos++
  }
  while (rest % 5n === 0n) {
    rest /= 5n
    fives++
  }
  if (rest !== 1n) return undefined
  const places = Math.max(twos, fives)
  const scaled = (numerator * 10n ** BigInt(places)) / denominator
  const digits = scaled.toString().padStart(places + 1, '0')
  const point = digits.length - places
  return places === 0 ? digits : `${digits.slice(0, point)}.${digits.slice(point)}`
}

/** Whether an exact rational ends as a decimal, so its digits are all it takes to write it. */
export const terminatesAsDecimal = (value: Fraction): boolean =>
  terminatingDigits(BigInt(value.n), BigInt(value.d)) !== undefined

/** An exact rational's TeX, grouped in threes as the calculator groups digits: a decimal, or a fraction of n and d. */
export function exactTex(value: Fraction): string {
  const sign = value.s < 0 ? '-' : ''
  const decimal = terminatingDigits(BigInt(value.n), BigInt(value.d))
  if (decimal === undefined)
    return `${sign}\\frac{${groupedWhole(String(value.n))}}{${groupedWhole(String(value.d))}}`
  const [whole, fraction] = decimal.split('.')
  const tail = fraction === undefined ? '' : `.${fraction.replace(/(\d{3})(?=\d)/g, '$1\\,')}`
  return sign + groupedWhole(whole) + tail
}

/** Digits in threes from the right, with a thin space between the groups. */
const groupedWhole = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '\\,')

/** An exact rational as symbolic text: its digits when whole, a decimal when it ends, else n/d. */
export function exactSymbolicText(value: Fraction): string {
  const sign = value.s < 0 ? '-' : ''
  const numerator = BigInt(value.n)
  const denominator = BigInt(value.d)
  const decimal = terminatingDigits(numerator, denominator)
  return decimal === undefined ? `${sign}${numerator}/${denominator}` : `${sign}${decimal}`
}

const scalarText = (value: unknown): string => {
  if (isUnit(value)) return formatUnit(value)
  if (isComplex(value)) return complexText(value)
  if (typeof value === 'number') return numberText(value, RESULT_DIGITS)
  if (isFraction(value)) return value.toFraction()
  if (isBigNumber(value)) return bigNumberText(value)
  return String(value)
}

/** A math.js record such as the result of eigs: a plain object whose fields are its values. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/** A record's fields as `name: value`, leaving out its functions, as math.js reads a record back. */
const fieldsText = (record: Record<string, unknown>): string =>
  Object.entries(record)
    .filter(([, field]) => typeof field !== 'function')
    .map(
      ([name, field]) =>
        `${PLAIN_NAME.test(name) ? name : JSON.stringify(name)}: ${bracketed(field)}`,
    )
    .join(', ')

/**
 * A matrix, a list or a record nested in one, with each row in brackets as math.js writes it.
 * A string is quoted here, or math.js would read it back as a variable.
 */
const bracketed = (value: unknown): string => {
  if (isMatrix(value)) return bracketed(value.toArray())
  if (Array.isArray(value)) return `[${value.map(bracketed).join(', ')}]`
  if (isRecord(value)) return `{${fieldsText(value)}}`
  if (typeof value === 'string') return JSON.stringify(value)
  return scalarText(value)
}

/**
 * A value as text, with units keeping their @ wherever they sit. A matrix is bracketed; a plain list
 * joins its items with commas, as String does, so a list that math.js cannot read back stays so.
 * A record is braced, with each field as math.js writes it. Numbers are written to RESULT_DIGITS
 * significant digits, so float noise is not shown.
 */
export function formatValue(value: unknown): string {
  if (isMatrix(value) || isRecord(value)) return bracketed(value)
  // a list of records is bracketed, as a list of numbers is not, so its text reads back as a list
  if (Array.isArray(value))
    return value.some(isRecord) ? bracketed(value) : value.map(formatValue).join(',')
  return scalarText(value)
}
