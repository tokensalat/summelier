import { maskCode } from './cas.ts'
import { parse } from './math.ts'
import { applyEdits, type Edit, type TypedText } from './percent.ts'

const LAST_CODE_POINT = 0x10ffff

// an uppercase base prefix, the only thing readPrefixes changes; masking code only removes characters, so text
// without one has no edits and is returned as it is
const UPPERCASE_PREFIX_CANDIDATE = /0[XOB]/

// math.js reads a surrogate pair as one character, so a code point is tested as the pair its parser would see
const isNameCodePoint = (codePoint: number): boolean => {
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return false
  const character = String.fromCodePoint(codePoint)
  return character.length === 1
    ? parse.isAlpha(character, '', '')
    : parse.isAlpha(character[0], '', character[1])
}

const hex = (codePoint: number): string => `\\u{${codePoint.toString(16)}}`

// the name characters as a character class, grouped into runs, so the class is exactly what the parser accepts
const nameCharacterClass = (): string => {
  const runs: string[] = []
  let start = -1
  let end = -1
  for (let codePoint = 0; codePoint <= LAST_CODE_POINT + 1; codePoint++) {
    if (codePoint <= LAST_CODE_POINT && isNameCodePoint(codePoint)) {
      if (start < 0) start = codePoint
      end = codePoint
      continue
    }
    if (start < 0) continue
    runs.push(start === end ? hex(start) : `${hex(start)}-${hex(end)}`)
    start = -1
  }
  return runs.join('')
}

// Read left to right, each token is either a base literal that starts with a prefix (0X and 0O always, 0B only
// before a digit; 0B alone is zero bytes), a decimal number with its exponent (1e-0X), or a name (a$0XF, x0XF, a1e).
// A base literal takes its name characters and, as in math.js, one radix point and the characters after it (0X1.1E).
const buildToken = (): RegExp => {
  // a name character, and a digit, which math.js also reads inside a name
  const NAME_CHARACTER = `[${nameCharacterClass()}0-9]`
  return new RegExp(
    String.raw`0(?:[xob]|[XO]|B(?=[0-9]))${NAME_CHARACTER}*(?:\.${NAME_CHARACTER}*)?` +
      String.raw`|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?` +
      String.raw`|${NAME_CHARACTER}+`,
    'gu',
  )
}

// probing every code point costs tens of milliseconds, so the token is built on the first text that needs it
let cachedToken: RegExp | undefined
const token = (): RegExp => {
  if (cachedToken === undefined) cachedToken = buildToken()
  return cachedToken
}

/**
 * The typed text with each uppercase base prefix read as its lowercase one, so 0XFF reads as 0xFF. A name, a longer
 * number, an exponent or a comment is left alone, and the prefix keeps its length, so positions map straight across.
 */
export function readPrefixes(text: string): TypedText {
  if (!UPPERCASE_PREFIX_CANDIDATE.test(text)) return applyEdits(text, [])
  const edits = [...maskCode(text).matchAll(token())]
    .filter((match) => /^0[XOB]/.test(match[0]))
    .map((match): Edit => ({
      start: match.index,
      end: match.index + 2,
      text: match[0].slice(0, 2).toLowerCase(),
    }))
  return applyEdits(text, edits)
}

/**
 * The typed text with × and ÷ read as * and /, where they are code. A string or a comment keeps them as typed.
 * Each sign is one character, as its ASCII spelling is, so positions map straight across.
 */
export function readOperators(text: string): string {
  if (!/[×÷]/.test(text)) return text
  const code = maskCode(text)
  return text
    .split('')
    .map((c, i) => (code[i] === '×' ? '*' : code[i] === '÷' ? '/' : c))
    .join('')
}
