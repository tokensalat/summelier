import { evaluate, isFunctionNode, parse } from './math.ts'

/** Compute Engine's function names where math.js has another one. */
const MATH_NAMES: Readonly<Record<string, string>> = {
  Ln: 'log',
  Arcsin: 'asin',
  Arccos: 'acos',
  Arctan: 'atan',
  Arccot: 'acot',
  Arcsec: 'asec',
  Arccsc: 'acsc',
  Arctan2: 'atan2',
  Arsinh: 'asinh',
}

const CONSTANT_NAMES: Readonly<Record<string, string>> = {
  Pi: 'pi',
  ExponentialE: 'e',
  ImaginaryUnit: 'i',
}

// how tightly a piece binds: a piece is grouped when it binds less than the place it stands in
const SUM = 1
const PRODUCT = 2
const NEGATIVE = 3
const POWER = 4
const ATOM = 5

interface Piece {
  readonly text: string
  readonly binds: number
}

const atom = (text: string): Piece => ({ text, binds: ATOM })

/** The piece with brackets round it when it binds less than `min`. */
function grouped(json: unknown, min: number): string | undefined {
  const piece = pieceOf(json)
  if (!piece) return undefined
  return piece.binds < min ? `(${piece.text})` : piece.text
}

function symbolOf(name: string): Piece | undefined {
  if (name === 'NegativeInfinity') return { text: '-Infinity', binds: NEGATIVE }
  if (name === 'PositiveInfinity') return atom('Infinity')
  return atom(CONSTANT_NAMES[name] ?? name.replace(/^['"]|['"]$/g, ''))
}

function numberOf(value: number): Piece | undefined {
  if (!Number.isFinite(value)) return undefined
  return { text: String(value), binds: value < 0 ? NEGATIVE : ATOM }
}

// a positive integer before a letter, a bracket or a function call reads as 2x, 2(x), 2sin(x); a word does not
const JOINED_BY_NUMBER = /^(?:[A-Za-z](?![A-Za-z])|[A-Za-z]+\(|\()/

/** Joins operands; a word is written with * after a number, so 32Bit does not read as one word. */
function product(args: readonly unknown[]): Piece | undefined {
  const parts = args.map((a) => grouped(a, PRODUCT))
  if (parts.some((part) => part === undefined)) return undefined
  let text = ''
  args.forEach((_arg, i) => {
    const part = parts[i] ?? ''
    const previous = args[i - 1]
    const implicit =
      i > 0 &&
      typeof previous === 'number' &&
      Number.isInteger(previous) &&
      JOINED_BY_NUMBER.test(part)
    text += i === 0 ? part : implicit ? part : ` * ${part}`
  })
  return { text, binds: PRODUCT }
}

function functionCall(head: string, args: readonly unknown[]): Piece | undefined {
  const texts = args.map((a) => pieceOf(a)?.text)
  if (texts.some((text) => text === undefined)) return undefined
  const name = MATH_NAMES[head] ?? head.charAt(0).toLowerCase() + head.slice(1)
  return atom(`${name}(${texts.join(', ')})`)
}

/** A number's imaginary unit with its real part: i, -2i or 2 + 3i, as math.js reads them. */
function numericComplex(re: number, im: number): Piece {
  const magnitude = Math.abs(im) === 1 ? 'i' : `${Math.abs(im)}i`
  if (re === 0)
    return { text: `${im < 0 ? '-' : ''}${magnitude}`, binds: im < 0 ? NEGATIVE : PRODUCT }
  return { text: `${re} ${im < 0 ? '-' : '+'} ${magnitude}`, binds: SUM }
}

/** A complex number; a part that is an expression is written as one, with * i, as in sqrt(3)/2 * i. */
function complexOf(re: unknown, im: unknown): Piece | undefined {
  if (typeof re === 'number' && typeof im === 'number') return numericComplex(re, im)
  const imaginary = grouped(im, PRODUCT)
  const real = re === 0 ? undefined : grouped(re, SUM)
  if (imaginary === undefined || (re !== 0 && real === undefined)) return undefined
  const term = `${imaginary} * i`
  return real === undefined
    ? { text: term, binds: PRODUCT }
    : { text: `${real} + ${term}`, binds: SUM }
}

/** A sum's text: a negative term reads as a subtraction, as in 3 - 1 rather than 3 + -1. */
function sumOf(pieces: readonly Piece[]): string {
  return pieces
    .map((piece, i) => {
      if (i === 0) return piece.text
      return piece.text.startsWith('-') ? ` - ${piece.text.slice(1)}` : ` + ${piece.text}`
    })
    .join('')
}

/** The pieces of every argument, or undefined when one of them has no text. */
function piecesOf(args: readonly unknown[]): Piece[] | undefined {
  const pieces = args.map((arg) => pieceOf(arg))
  return pieces.every((piece): piece is Piece => piece !== undefined) ? pieces : undefined
}

// set while an input names cbrt: its cube roots read back as cbrt, which math.js reads as real at a negative point
let cubeRootsAsCbrt = false

/** Runs `write` with cube roots written as cbrt when `on`, so a result of a cbrt input reads back real. */
export function withCubeRootsAsCbrt<T>(on: boolean, write: () => T): T {
  const previous = cubeRootsAsCbrt
  cubeRootsAsCbrt = on
  try {
    return write()
  } finally {
    cubeRootsAsCbrt = previous
  }
}

/** A power with a fraction p/3 as its exponent, as cbrt(base) to the power p, when cube roots read as cbrt. */
function cubeRootPower(base: unknown, exponent: unknown): Piece | undefined {
  if (!cubeRootsAsCbrt || !Array.isArray(exponent)) return undefined
  const [head, numerator, denominator] = exponent
  if (head !== 'Rational' || denominator !== 3 || !Number.isInteger(numerator)) return undefined
  const root = grouped(base, ATOM)
  if (root === undefined) return undefined
  if (numerator === 1) return atom(`cbrt(${root})`)
  const power = typeof numerator === 'number' && numerator < 0 ? `(${numerator})` : numerator
  return { text: `cbrt(${root})^${power}`, binds: POWER }
}

function operatorOf(head: string, args: readonly unknown[]): Piece | undefined {
  if (head === 'Multiply') return product(args)
  const [a, b] = args
  switch (head) {
    case 'Complex':
      return complexOf(a, b)
    case 'Add': {
      const pieces = piecesOf(args)
      return pieces && { text: sumOf(pieces), binds: SUM }
    }
    case 'List': {
      const pieces = piecesOf(args)
      return pieces && { text: `[${pieces.map((piece) => piece.text).join(', ')}]`, binds: ATOM }
    }
    case 'Subtract': {
      const left = grouped(a, SUM)
      const right = grouped(b, PRODUCT)
      return left !== undefined && right !== undefined
        ? { text: `${left} - ${right}`, binds: SUM }
        : undefined
    }
    case 'Divide': {
      const left = grouped(a, PRODUCT)
      const right = grouped(b, POWER)
      return left !== undefined && right !== undefined
        ? { text: `${left}/${right}`, binds: PRODUCT }
        : undefined
    }
    case 'Power': {
      const cube = cubeRootPower(a, b)
      if (cube) return cube
      const base = grouped(a, ATOM)
      const exponent = grouped(b, ATOM)
      return base !== undefined && exponent !== undefined
        ? { text: `${base}^${exponent}`, binds: POWER }
        : undefined
    }
    case 'Root': {
      const base = grouped(a, ATOM)
      if (base === undefined || typeof b !== 'number') return undefined
      if (cubeRootsAsCbrt && b === 3) return atom(`cbrt(${base})`)
      return { text: `${base}^(1/${b})`, binds: POWER }
    }
    case 'Negate': {
      const inner = grouped(a, POWER)
      return inner !== undefined ? { text: `-${inner}`, binds: NEGATIVE } : undefined
    }
    case 'Rational': {
      return typeof a === 'number' && typeof b === 'number'
        ? { text: `${a}/${b}`, binds: PRODUCT }
        : undefined
    }
  }
  return undefined
}

/** The piece for a MathJSON value, or undefined when this writer does not know its shape. */
function pieceOf(json: unknown): Piece | undefined {
  if (typeof json === 'number') return numberOf(json)
  if (typeof json === 'string') return symbolOf(json)
  if (!Array.isArray(json) || typeof json[0] !== 'string') return undefined
  const [head, ...args] = json
  return operatorOf(head, args) ?? functionCall(head, args)
}

/**
 * CAS text written the way math.js reads it, so a result can be read back as ans. Compute Engine's own
 * text writes a cube root as root(3)(x), which math.js reads as a product: this writer keeps the powers.
 */
export function mathText(json: unknown): string | undefined {
  return pieceOf(json)?.text
}

// Compute Engine quotes a name it does not know, as in "Bit", which math.js reads as text
const QUOTED_NAME = /"([A-Za-z_]\w*)"/g

/** `text` with the quotes Compute Engine puts round a name it does not know taken off. */
export const unquoteNames = (text: string): string => text.replace(QUOTED_NAME, '$1')

/** True when math.js reads `text` and can evaluate every function in it, so it can be used as ans. */
export function isEvaluable(text: string): boolean {
  try {
    let known = true
    parse(text).traverse((node) => {
      if (isFunctionNode(node) && !isFunction(node.fn.name)) known = false
    })
    return known
  } catch {
    return false
  }
}

function isFunction(name: string): boolean {
  try {
    return typeof evaluate(name) === 'function'
  } catch {
    return false
  }
}
