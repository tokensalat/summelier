import { maskCode } from './cas.ts'
import { applyEdits, type Edit, type TypedText } from './percent.ts'

// an uppercase base prefix that starts a number: 0X and 0O always, 0B only before a digit (0B alone is zero bytes)
const UPPER_PREFIX = /(?<![\p{L}\p{N}_.])0(?:[XO]|B(?=[0-9]))/gu

/**
 * The typed text with each uppercase base prefix read as its lowercase one, so 0XFF reads as 0xFF. A name, a longer
 * number or a comment is left alone, and the prefix keeps its length, so positions map straight across.
 */
export function readPrefixes(text: string): TypedText {
  const edits = [...maskCode(text).matchAll(UPPER_PREFIX)].map((match): Edit => ({
    start: match.index,
    end: match.index + match[0].length,
    text: match[0].toLowerCase(),
  }))
  return applyEdits(text, edits)
}
