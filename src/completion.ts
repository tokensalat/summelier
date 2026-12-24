import { COMMANDS } from './cas.ts'
import { funcOf, type Vars } from './engine.ts'
import { UNIT_MARK } from './math.ts'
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
  /** a number and a space come before it, as in `5 cm` */
  readonly afterNumber: boolean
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

// the CAS commands are typed on the Calc tab only: a graph cannot plot them yet
export const COMMAND_NAMES: readonly string[] = Object.keys(COMMANDS)

const UNIT_NAMES: readonly string[] = [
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

// a single-letter unit is written with @, since a bare letter is a variable
export const UNITS: readonly string[] = UNIT_NAMES.map((name) =>
  name.length === 1 ? UNIT_MARK + name : name,
)

// a name that starts right after a digit or a dot is part of a number, not a name; @ starts a unit name
// a unit may follow a digit, as in 3@m, but a name may not come before its @
const NAME_BEFORE_CARET = /(?<![\w.@])[A-Za-z_]\w*$|(?<![A-Za-z_.])@\w*$/
const NUMBER_BEFORE_SPACE = /\d[ \t]+$/

/** The name that ends at `caret`, or undefined when the caret is inside or after no name. */
export function identifierAt(text: string, caret: number): Identifier | undefined {
  if (/\w/.test(text.charAt(caret))) return undefined
  const match = NAME_BEFORE_CARET.exec(text.slice(0, caret))
  if (!match) return undefined
  const start = caret - match[0].length
  return {
    start,
    end: caret,
    word: match[0],
    afterNumber: NUMBER_BEFORE_SPACE.test(text.slice(0, start)),
  }
}

// after a number and a space a unit is the likelier word, so units rank before functions
function unitsFirst(candidates: readonly Completion[]): Completion[] {
  return [
    ...candidates.filter((c) => c.kind === 'unit'),
    ...candidates.filter((c) => c.kind !== 'unit'),
  ]
}

/**
 * The candidates that start with the typed word: an exact match first, then the rest in order. None
 * below MIN_PREFIX, and none when the only match is the word itself.
 */
export function completionsFor(typed: Identifier, candidates: readonly Completion[]): Completion[] {
  // a unit typed with @ has been asked for by that mark alone
  if (typed.word.length < MIN_PREFIX && !typed.word.startsWith(UNIT_MARK)) return []
  const ordered = typed.afterNumber ? unitsFirst(candidates) : candidates
  const matches = ordered.filter((c) => c.name.startsWith(typed.word))
  const exact = matches.filter((c) => c.name === typed.word)
  if (matches.length === 1 && exact.length === 1) return []
  return [...exact, ...matches.filter((c) => c.name !== typed.word)].slice(0, MAX_SHOWN)
}

const named = (names: readonly string[], kind: Completion['kind']): Completion[] =>
  names.map((name) => ({ name, kind }))

/**
 * Every name the input can complete, in the order they are offered. A user name hides a built-in of
 * the same name; a unit may share its name with a function (`min`), and both are offered.
 */
export function candidatesFor(vars: Vars, hasAns: boolean): Completion[] {
  const userNames = Object.keys(vars).map((name): Completion => ({
    name,
    kind: funcOf(vars, name) ? 'function' : 'variable',
  }))
  const userNameSet = new Set(Object.keys(vars))
  const all = [
    ...userNames,
    ...named(hasAns ? ['ans'] : [], 'ans'),
    ...named(MATH_FUNCTIONS, 'function'),
    ...named(COMMAND_NAMES, 'function'),
    ...named(['pi'], 'constant'),
    ...named(UNITS, 'unit').filter((c) => !userNameSet.has(c.name)),
  ]
  const seen = new Set<string>()
  return all.filter((c) => {
    const key = c.kind === 'unit' ? `unit ${c.name}` : c.name
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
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

/** A CAS command, unless the user has a variable of that name, which is their own name. */
const isBuiltinCommand = (name: string, vars: Vars) =>
  COMMAND_NAMES.includes(name) && !Object.hasOwn(vars, name)

/** The candidates a tab completes from: units are left out on the Graph tab, where they would not plot. */
export function poolFor(vars: Vars, hasAns: boolean, tab: 'calc' | 'graph'): Completion[] {
  const all = candidatesFor(vars, hasAns)
  return tab === 'graph'
    ? all.filter((c) => c.kind !== 'unit' && !isBuiltinCommand(c.name, vars))
    : all
}

/** The chip text: a function shows its brackets, so the chip says it takes arguments. */
export function labelOf(completion: Completion): string {
  return completion.kind === 'function' ? `${completion.name}()` : completion.name
}
