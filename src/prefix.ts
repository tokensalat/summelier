import { maskCode } from './cas.ts'
import { applyEdits, type Edit, type TypedText } from './percent.ts'

// Read left to right, each token is either a base literal that starts with an uppercase prefix (0X and 0O always, 0B
// only before a digit; 0B alone is zero bytes), a lowercase base literal (0x1E), a decimal number with its exponent
// (1e-0X), or a name (a$0XF, x0XF, a1e). A literal is taken whole, so no 0 inside it starts a prefix of its own.
const TOKEN =
  /0(?:[XO]|B(?=[0-9]))[\p{L}\p{N}_]*|0[xob][\p{L}\p{N}_]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[\p{L}\p{M}\p{N}_$\p{So}][\p{L}\p{M}\p{N}_$\p{So}]*/gu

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
