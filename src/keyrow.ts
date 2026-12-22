import type { TextEdit } from './recall.ts'

/** A touch key: what the button shows, its accessible name, and what it inserts. */
export interface MathKey {
  readonly label: string
  readonly title: string
  readonly insert: string
  /** where the caret lands, counted from the start of `insert`; default: after it */
  readonly caret?: number
}

// the engine names: sqrt, abs, pi and e are functions or constants it evaluates as they are
export const KEYROW: readonly MathKey[] = [
  { label: '(', title: 'Open parenthesis', insert: '(' },
  { label: ')', title: 'Close parenthesis', insert: ')' },
  { label: '^', title: 'Power', insert: '^' },
  { label: '√', title: 'Square root', insert: 'sqrt()', caret: 5 },
  { label: 'π', title: 'Pi', insert: 'pi' },
  { label: 'x', title: 'Variable x', insert: 'x' },
  { label: '=', title: 'Equals', insert: '=' },
  { label: ',', title: 'Comma', insert: ',' },
  { label: '|x|', title: 'Absolute value', insert: 'abs()', caret: 4 },
  { label: 'e', title: "Euler's number", insert: 'e' },
  { label: '·', title: 'Multiply', insert: '*' },
  { label: '÷', title: 'Divide', insert: '/' },
]

/** Replaces text[start:end] with the key, and puts the caret where the key says. */
export function insertKey(text: string, start: number, end: number, key: MathKey): TextEdit {
  const caret = start + (key.caret ?? key.insert.length)
  return { text: text.slice(0, start) + key.insert + text.slice(end), caret }
}
