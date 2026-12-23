import { funcOf, type Vars } from './engine.ts'
import type { TextEdit } from './recall.ts'

/** A name the input can complete: a user name, `ans`, a math.js function, a constant or a unit. */
export interface Completion {
  readonly name: string
  /** `function` takes brackets; `variable` and `constant` are values; `unit` follows a number. */
  readonly kind: 'variable' | 'function' | 'ans' | 'constant' | 'unit'
}

/** The identifier that ends at the caret: `word` is `text.slice(start, end)`. */
export interface Identifier {
  readonly start: number
  readonly end: number
  readonly word: string
}

/** Two letters: one letter is too often a variable or the start of a number with a unit. */
export const MIN_PREFIX = 2
export const MAX_SHOWN = 5

export const MATH_FUNCTIONS: readonly string[] = [
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'sinh',
  'cosh',
  'tanh',
  'sqrt',
  'cbrt',
  'abs',
  'log',
  'log10',
  'log2',
  'exp',
  'floor',
  'ceil',
  'round',
  'sign',
  'min',
  'max',
  'hypot',
  'gcd',
  'lcm',
  'mod',
]

export const UNITS: readonly string[] = [
  'm',
  'cm',
  'mm',
  'km',
  'in',
  'ft',
  'yd',
  'mi',
  'g',
  'kg',
  'lb',
  'oz',
  's',
  'ms',
  'min',
  'h',
  'day',
  'N',
  'Pa',
  'bar',
  'J',
  'kJ',
  'W',
  'kW',
  'V',
  'A',
  'ohm',
  'K',
  'degC',
  'degF',
  'L',
  'ml',
  'gal',
  'rad',
  'deg',
]

// a name that starts right after a digit or a dot is part of a number, not a name
const NAME_BEFORE_CARET = /(?<![\w.])[A-Za-z_]\w*$/

/** The name that ends at `caret`, or undefined when the caret is inside or after no name. */
export function identifierAt(text: string, caret: number): Identifier | undefined {
  if (/\w/.test(text.charAt(caret))) return undefined
  const match = NAME_BEFORE_CARET.exec(text.slice(0, caret))
  if (!match) return undefined
  return { start: caret - match[0].length, end: caret, word: match[0] }
}

/** The candidates that start with `word`, in order; none below MIN_PREFIX or when only the word itself matches. */
export function completionsFor(word: string, candidates: readonly Completion[]): Completion[] {
  if (word.length < MIN_PREFIX) return []
  const matches = candidates.filter((c) => c.name.startsWith(word))
  if (matches.length === 1 && matches[0].name === word) return []
  return matches.slice(0, MAX_SHOWN)
}

const named = (names: readonly string[], kind: Completion['kind']): Completion[] =>
  names.map((name) => ({ name, kind }))

/** Every name the input can complete, in the order they are offered; a name listed twice keeps its first kind. */
export function candidatesFor(vars: Vars, hasAns: boolean): Completion[] {
  const userNames = Object.keys(vars).map((name): Completion => ({
    name,
    kind: funcOf(vars, name) ? 'function' : 'variable',
  }))
  const all = [
    ...userNames,
    ...named(hasAns ? ['ans'] : [], 'ans'),
    ...named(MATH_FUNCTIONS, 'function'),
    ...named(['pi'], 'constant'),
    ...named(UNITS, 'unit'),
  ]
  const byName = new Map<string, Completion>()
  for (const candidate of all)
    if (!byName.has(candidate.name)) byName.set(candidate.name, candidate)
  return [...byName.values()]
}

/** The text with `span` replaced by `completion`; a function takes an opening bracket unless one already follows. */
export function acceptCompletion(
  text: string,
  span: { readonly start: number; readonly end: number },
  completion: Completion,
): TextEdit {
  const before = text.slice(0, span.start)
  const after = text.slice(span.end)
  const isCall = completion.kind === 'function'
  const bracket = isCall && !after.startsWith('(') ? '(' : ''
  const head = before + completion.name + bracket
  return { text: head + after, caret: before.length + completion.name.length + (isCall ? 1 : 0) }
}
