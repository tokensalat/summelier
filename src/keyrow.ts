import type { TextEdit } from './recall.ts'

/** A touch key: what the button shows, its accessible name, and what it inserts. */
export interface MathKey {
  readonly label: string
  readonly title: string
  readonly insert: string
  /** where the caret lands, counted from the start of `insert`; default: after it */
  readonly caret?: number
  /** shown in italic serif, as maths writes variables; constants such as pi stay upright */
  readonly italic?: boolean
}

// the engine names: sqrt, abs and pi are functions or constants it evaluates as they are
export const KEYROW: readonly MathKey[] = [
  { label: '(', title: 'Open parenthesis', insert: '(' },
  { label: ')', title: 'Close parenthesis', insert: ')' },
  { label: '^', title: 'Power', insert: '^' },
  { label: '√', title: 'Square root', insert: 'sqrt()', caret: 5 },
  { label: '|x|', title: 'Absolute value', insert: 'abs()', caret: 4, italic: true },
  { label: 'π', title: 'Pi', insert: 'pi' },
  { label: 'x', title: 'Variable x', insert: 'x', italic: true },
  { label: '+', title: 'Plus', insert: '+' },
  // a true minus sign on the key, but the engine reads only the ASCII hyphen
  { label: '−', title: 'Minus', insert: '-' },
  { label: '×', title: 'Multiply', insert: '*' },
  { label: '÷', title: 'Divide', insert: '/' },
  { label: '=', title: 'Equals', insert: '=' },
]

const LETTER = /[a-z]/i
const NAME_CHARACTER = /[a-z\d_@]/i
// a name may end in digits or an underscore, so the last letter is not always the last character
const NAME_END = /[a-z_]\w*$/i

/** A star before the key: names would fuse into one. */
function leadStar(before: string, insert: string): string {
  const fusesNames = NAME_END.test(before) && LETTER.test(insert.charAt(0))
  return fusesNames ? '*' : ''
}

/** A star after the key: a name ending in a letter absorbs a following letter, digit, _ or @. */
function trailStar(insert: string, after: string): string {
  return LETTER.test(insert.slice(-1)) && NAME_CHARACTER.test(after.charAt(0)) ? '*' : ''
}

/** Replaces text[start:end] with the key, and puts the caret where the key says. */
export function insertKey(text: string, start: number, end: number, key: MathKey): TextEdit {
  const before = text.slice(0, start)
  const after = text.slice(end)
  const lead = leadStar(before, key.insert)
  const trail = trailStar(key.insert, after)
  const caret = start + lead.length + (key.caret ?? key.insert.length)
  return { text: before + lead + key.insert + trail + after, caret }
}

/** The caret span of a text field; a null end means the field reports no selection. */
export interface SelectedText {
  readonly selectionStart: number | null
  readonly selectionEnd: number | null
}

/** Inserts at the selection of `field`; with no field, or no selection, the key goes at the end. */
export function insertAtSelection(
  text: string,
  field: SelectedText | null | undefined,
  key: MathKey,
): TextEdit {
  return insertKey(
    text,
    field?.selectionStart ?? text.length,
    field?.selectionEnd ?? text.length,
    key,
  )
}
