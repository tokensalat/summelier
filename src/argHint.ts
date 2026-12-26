import { INFINITY_NAMES, maskCode, type Argument, type Call } from './cas.ts'
import { casCalls, isConstantName, type Vars } from './engine.ts'

/** A piece of the signature; `current` marks the argument the caret is in. */
export interface SignaturePart {
  readonly text: string
  readonly current: boolean
}

// `{name}` is an argument slot, numbered in order; the text around it is the signature as the docs write it
const DIFF = 'diff({expr} [, {var}])'
const FACTOR = 'factor({expr})'
const EXPAND = 'expand({expr})'
const SIMPLIFY = 'simplify({expr})'
const SOLVE = 'solve({lhs = rhs} [, {var}])'
const INTEGRATE_INDEFINITE = 'integrate({expr} [, {var}])'
const INTEGRATE_DEFINITE = 'integrate({expr}, {a}, {b})'
const INTEGRATE_DEFINITE_VAR = 'integrate({expr}, [{var},] {a}, {b})'
const LIMIT = 'limit({expr}, {point})'
const LIMIT_VAR = 'limit({expr}, [{var},] {point})'
const LIMIT_WITH_VAR = 'limit({expr}, {var}, {point})'

const NAME = /^[A-Za-z_]\w*$/
const OR: SignaturePart = { text: ' or ', current: false }
// a marker placed at the caret survives masking only where the caret is in code, not in a string or comment
const MARKER = '\u0000'

/** A name that is not a constant such as pi, e or inf: it may be the variable. */
const isVariableName = (text: string): boolean =>
  NAME.test(text) && !isConstantName(text) && !INFINITY_NAMES.has(text)

/** A name or nothing as the second argument: it may be the variable, so the optional variable shows. */
function mayBeVariable(args: readonly Argument[]): boolean {
  if (args.length > 2) return false
  return args.length < 2 || args[1].text === '' || isVariableName(args[1].text)
}

/** Four arguments name the variable; an open bracket with three and a name second does too, as it is still being typed. */
function namesVariable({ args, closed }: Call): boolean {
  if (args.length >= 4) return true
  return !closed && args.length === 3 && isVariableName(args[1].text)
}

/** The signature forms that fit what is typed: integrate and limit show the one with a variable first when it may be there. */
function formsOf(call: Call): readonly string[] {
  const { name, args, closed } = call
  switch (name) {
    case 'diff':
      return [DIFF]
    case 'factor':
      return [FACTOR]
    case 'expand':
      return [EXPAND]
    case 'simplify':
      return [SIMPLIFY]
    case 'solve':
      return [SOLVE]
    case 'integrate':
      if (mayBeVariable(args)) return [INTEGRATE_INDEFINITE, INTEGRATE_DEFINITE_VAR]
      return [namesVariable(call) ? INTEGRATE_DEFINITE_VAR : INTEGRATE_DEFINITE]
    case 'limit':
      if (closed && args.length === 2) return [LIMIT]
      if (mayBeVariable(args)) return [LIMIT_VAR]
      return [args.length >= 3 ? LIMIT_WITH_VAR : LIMIT]
  }
}

/** The argument the caret is in: the first whose end reaches the caret, or none past the last one. */
function argumentAt(call: Call, caret: number): number {
  const index = call.args.findIndex((arg) => caret <= arg.end)
  return index === -1 ? call.args.length : index
}

/** The template as parts, its `{name}` slots numbered in order; the slot at `current` is highlighted. */
function partsOf(template: string, current: number): SignaturePart[] {
  const pieces = template.split(/(\{[^}]*\})/).filter((piece) => piece !== '')
  let slot = -1
  return pieces.map((piece) => {
    if (!piece.startsWith('{')) return { text: piece, current: false }
    slot += 1
    return { text: piece.slice(1, -1), current: slot === current }
  })
}

function partsOfForms(forms: readonly string[], current: number): SignaturePart[] {
  return forms.flatMap((form, i) => [...(i > 0 ? [OR] : []), ...partsOf(form, current)])
}

function inCode(text: string, caret: number): boolean {
  return maskCode(text.slice(0, caret) + MARKER + text.slice(caret))[caret] === MARKER
}

/** The caret is after the opening bracket and, when the bracket is closed, before the closing one. */
function holdsCaret(call: Call, caret: number): boolean {
  const last = call.closed ? call.end - 1 : call.end
  return caret > call.open && caret <= last
}

/**
 * The signature of the command whose brackets hold the caret, with the argument at the caret
 * highlighted; undefined when no command does, or the caret is in a string or comment.
 */
export function argumentHint(text: string, caret: number, vars: Vars): SignaturePart[] | undefined {
  if (caret < 0 || caret > text.length || !inCode(text, caret)) return undefined
  // calls come in the order they start, so the last one that holds the caret is the innermost
  const call = casCalls(text, vars)
    .filter((c) => holdsCaret(c, caret))
    .at(-1)
  if (!call) return undefined
  return partsOfForms(formsOf(call), argumentAt(call, caret))
}
