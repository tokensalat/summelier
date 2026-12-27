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
  Arcosh: 'acosh',
  Artanh: 'atanh',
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

// Compute Engine gives a number past a double's exact range as its digits; only a root asks for them
const DIGITS = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/

export const DIGITS_HEAD = 'SumeralDigits'

function digitsOf(num: unknown): Piece | undefined {
  if (typeof num !== 'string' || !DIGITS.test(num)) return undefined
  const text = num.replace(/\.0$/, '')
  return { text, binds: text.startsWith('-') ? NEGATIVE : ATOM }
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
  // Compute Engine's Log of one argument is base 10, where math.js's log of one is natural
  const written = head === 'Log' && texts.length === 1 ? [...texts, '10'] : texts
  return atom(`${name}(${written.join(', ')})`)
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
      const base = grouped(a, ATOM)
      const exponent = grouped(b, ATOM)
      return base !== undefined && exponent !== undefined
        ? { text: `${base}^${exponent}`, binds: POWER }
        : undefined
    }
    case 'Root': {
      const base = grouped(a, ATOM)
      return base !== undefined && typeof b === 'number'
        ? { text: `${base}^(1/${b})`, binds: POWER }
        : undefined
    }
    case 'Negate': {
      const inner = grouped(a, POWER)
      return inner !== undefined ? { text: `-${inner}`, binds: NEGATIVE } : undefined
    }
    case 'Rational': {
      const [top, bottom] = [a, b].map((part) =>
        typeof part === 'number' ? String(part) : pieceOf(part)?.text,
      )
      return top !== undefined && bottom !== undefined
        ? { text: `${top}/${bottom}`, binds: PRODUCT }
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
  if (head === DIGITS_HEAD) return digitsOf(args[0])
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
