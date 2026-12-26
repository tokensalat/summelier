import { maskCode } from './cas.ts'
import { applyEdits, type Edit, type TypedText } from './percent.ts'

// A name character as math.js reads one: letters, marks, digits, _, $, symbols, and the letter-like block U+2100-U+214F.
const NAME_CHARACTER = String.raw`[\p{L}\p{M}\p{N}_$\p{So}\u2100-\u214F]`

// Read left to right, each token is either a base literal that starts with a prefix (0X and 0O always, 0B only
// before a digit; 0B alone is zero bytes), a decimal number with its exponent (1e-0X), or a name (a$0XF, x0XF, a1e).
// A base literal takes its name characters and, as in math.js, one radix point and the characters after it (0X1.1E).
const TOKEN = new RegExp(
  String.raw`0(?:[xob]|[XO]|B(?=[0-9]))${NAME_CHARACTER}*(?:\.${NAME_CHARACTER}*)?` +
    String.raw`|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?` +
    String.raw`|${NAME_CHARACTER}+`,
  'gu',
)

/**
 * The typed text with each uppercase base prefix read as its lowercase one, so 0XFF reads as 0xFF. A name, a longer
 * number, an exponent or a comment is left alone, and the prefix keeps its length, so positions map straight across.
 */
export function readPrefixes(text: string): TypedText {
  const edits = [...maskCode(text).matchAll(TOKEN)]
    .filter((match) => /^0[XOB]/.test(match[0]))
    .map((match): Edit => ({
      start: match.index,
      end: match.index + 2,
      text: match[0].slice(0, 2).toLowerCase(),
    }))
  return applyEdits(text, edits)
}
