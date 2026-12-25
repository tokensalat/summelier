import { maskCode } from './cas.ts'
import { applyEdits, type Edit, type TypedText } from './percent.ts'

/** The angle unit the calculator reads a typed trigonometric function in. */
export const ANGLES = ['rad', 'deg'] as const
export type Angle = (typeof ANGLES)[number]
export const isAngle = (value: unknown): value is Angle =>
  typeof value === 'string' && (ANGLES as readonly string[]).includes(value)

// each trigonometric name with the degree version it reads as in degree mode; the degree names keep out of the user's way
const DEGREE_NAMES: ReadonlyMap<string, string> = new Map([
  ['sin', 'sin_deg'],
  ['cos', 'cos_deg'],
  ['tan', 'tan_deg'],
  ['sec', 'sec_deg'],
  ['csc', 'csc_deg'],
  ['cot', 'cot_deg'],
  ['asin', 'asin_deg'],
  ['acos', 'acos_deg'],
  ['atan', 'atan_deg'],
  ['acot', 'acot_deg'],
  ['asec', 'asec_deg'],
  ['acsc', 'acsc_deg'],
  ['atan2', 'atan2_deg'],
  ['arcsin', 'asin_deg'],
  ['arccos', 'acos_deg'],
  ['arctan', 'atan_deg'],
])

// the radian name each degree name stands for: the first name that shares a degree version
const RADIAN_NAMES: ReadonlyMap<string, string> = new Map(
  [...DEGREE_NAMES].reverse().map(([radian, degrees]) => [degrees, radian]),
)

/** The radian name a degree name stands for; any other name is itself. */
export const radianNameOf = (name: string): string => RADIAN_NAMES.get(name) ?? name

// a radian name written with _rad, as a radian result is pasted in degree mode: it is radian in either mode
const RADIAN_ALIASES: ReadonlyMap<string, string> = new Map(
  [...DEGREE_NAMES.keys()].map((radian) => [
    `${radian}_rad`,
    radianNameOf(DEGREE_NAMES.get(radian) ?? radian),
  ]),
)

// a name or a number, read whole: a name glued to a number, as 2sin, is a number then a name; x2sin is one name
const TOKEN = /[A-Za-z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g

// a name is called when a bracket follows it, spaces allowed
const isCalled = (code: string, end: number): boolean => /^\s*\(/.test(code.slice(end))

// a name is a callback when it is the last argument of a call, as sin in map([30], sin)
const isCallback = (code: string, start: number, end: number): boolean =>
  code.slice(0, start).trimEnd().endsWith(',') && code.slice(end).trimStart().startsWith(')')

// a name read as a function in degree mode: called, or passed as a callback
const isCalledOrCallback = (code: string, start: number, end: number): boolean =>
  isCalled(code, end) || isCallback(code, start, end)

const DEGREE_TEXT = new RegExp(
  `\\b(${[...DEGREE_NAMES.values(), ...RADIAN_ALIASES.keys()].join('|')})\\b`,
  'g',
)

/** A message or hint with each internal name written as the radian name the user typed. */
export const radianText = (text: string): string =>
  text.replace(DEGREE_TEXT, (name) => RADIAN_ALIASES.get(name) ?? radianNameOf(name))

/**
 * How a name is read in `angle`: a _rad name is always radian, and a radian trigonometric call is its degree
 * version in degree mode. A name the user owns keeps its own meaning, and so does a name that is not called.
 */
function readingOf(
  name: string,
  code: string,
  start: number,
  end: number,
  angle: Angle,
  owned: ReadonlySet<string>,
): string | undefined {
  if (owned.has(name)) return undefined
  const alias = RADIAN_ALIASES.get(name)
  if (alias !== undefined) return alias
  const degrees = DEGREE_NAMES.get(name)
  if (degrees === undefined || angle === 'rad') return undefined
  return isCalledOrCallback(code, start, end) ? degrees : undefined
}

/**
 * The typed text with each name read in `angle` (see readingOf), and a map of its positions back to the typed
 * text. Strings and comments are masked first, so a name there is left alone.
 */
export function translate(text: string, angle: Angle, owned: ReadonlySet<string>): TypedText {
  const code = maskCode(text)
  const edits = [...code.matchAll(TOKEN)].flatMap((match): Edit[] => {
    const start = match.index
    const end = start + match[0].length
    const written = readingOf(match[0], code, start, end, angle, owned)
    return written === undefined ? [] : [{ start, end, text: written }]
  })
  return applyEdits(text, edits)
}

// the trigonometric calls a result can write, in the names the text uses; arccot, arcsec and arccsc have no degree name
const TRIG_CALL_NAMES: ReadonlySet<string> = new Set([
  ...DEGREE_NAMES.keys(),
  'arccot',
  'arcsec',
  'arccsc',
])

// a call that is radian once written: a _rad name the user does not own, or a radian name radianCallsText rewrites
const isRadianCall = (name: string, owned: ReadonlySet<string>): boolean =>
  !owned.has(name) && (name.endsWith('_rad') || DEGREE_NAMES.has(name))

/**
 * Each trigonometric call or callback in `text`, in order: true where it is radian, false for a degree name or a
 * name the user owns. Pass the text before radianCallsText writes it, so ownership is read on the radian name, not on
 * its _rad rewrite. Its tex has one trigonometric head per mark, so the two line up by position. An owned callback is
 * left out: its tex is the plain name the user owns, with no head.
 */
export function radianCallMarks(text: string, owned: ReadonlySet<string>): boolean[] {
  const code = maskCode(text)
  return [...code.matchAll(TOKEN)].flatMap((match): boolean[] => {
    const name = match[0]
    const start = match.index
    const end = start + name.length
    if (!TRIG_CALL_NAMES.has(name.replace(/_rad$/, '')) || !isCalledOrCallback(code, start, end))
      return []
    if (!isCalled(code, end) && owned.has(name)) return []
    return [isRadianCall(name, owned)]
  })
}

/**
 * A radian result or definition as text to paste in degree mode: each radian call, and each radian callback such as
 * sin in map([30], sin), is written with _rad.
 */
export function radianCallsText(text: string, owned: ReadonlySet<string>): string {
  const code = maskCode(text)
  const edits = [...code.matchAll(TOKEN)].flatMap((match): Edit[] => {
    const start = match.index
    const end = start + match[0].length
    if (!DEGREE_NAMES.has(match[0]) || owned.has(match[0])) return []
    if (!isCalledOrCallback(code, start, end)) return []
    return [{ start, end, text: `${match[0]}_rad` }]
  })
  return applyEdits(text, edits).text
}
