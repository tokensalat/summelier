import { argumentsIn, closingIndex, isCommandName, maskCode } from './cas.ts'
import { isReservedTrigName, isTrigName } from './degrees.ts'
import { builtin, funcOf, functionHead, hasEquation, splitAtEquals, type Vars } from './engine.ts'
import { hasEngineValue, isEngineFunction, isUnitName, NO_BOUND } from './mathjson.ts'
import type { Edit } from './percent.ts'

// the percent words keep their reading: `7 % of(3)` is a modulo, not a product, as percent.ts reads it
const PERCENT_WORDS: ReadonlySet<string> = new Set(['of', 'off'])

// a name or a number, read whole: a name glued to a number is a number, then a name, so 2x is a product;
// `@` marks a unit, so @m is one name. A name after a dot belongs to another name and is no name here.
const TOKEN = /(?<![A-Za-z_.])(@?[A-Za-z_]\w*)|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g

const CALL_OPEN = /\s*\(/y

interface NameUse {
  readonly name: string
  /** The position of the bracket that follows the name, spaces allowed; undefined when none follows. */
  readonly open: number | undefined
}

function nameUses(code: string): NameUse[] {
  return [...code.matchAll(TOKEN)].flatMap((match) => {
    const name = match[1]
    if (name === undefined) return []
    const end = match.index + match[0].length
    CALL_OPEN.lastIndex = end
    const call = CALL_OPEN.exec(code)
    return [{ name, open: call === null ? undefined : end + call[0].length - 1 }]
  })
}

/** The names a statement of the input defines as functions, `f` in `f(x) = x^2`, as the engine reads a head. */
function definedFunctionNames(code: string): ReadonlySet<string> {
  const names = code.split(/[;\n]/).flatMap((statement) => {
    if (!hasEquation(statement)) return []
    const head = functionHead(splitAtEquals(statement)[0])
    return head ? [head.name] : []
  })
  return new Set(names)
}

/** A name the calculator reads as a call however it is used: a function, a command, or a function the input defines. */
function isFunctionName(name: string, vars: Vars, defined: ReadonlySet<string>): boolean {
  return (
    defined.has(name) ||
    funcOf(vars, name) !== undefined ||
    builtin(name) ||
    isEngineFunction(name) ||
    isCommandName(name) ||
    isTrigName(name) ||
    isReservedTrigName(name)
  )
}

/** A name that holds a value: a defined variable or a parameter, a unit, or a constant. */
function isValueName(name: string, vars: Vars): boolean {
  return (
    (Object.hasOwn(vars, name) && funcOf(vars, name) === undefined) ||
    isUnitName(name, NO_BOUND) ||
    hasEngineValue(name)
  )
}

/**
 * The edits that make a name written before one bracket a product, as `x(x+1)` reads `x*(x+1)`. A name is a value
 * when vars or the input use it as one; a name the input never uses plainly stays a call, as `f(5)` does.
 */
export function impliedProductEdits(input: string, vars: Vars): Edit[] {
  const code = maskCode(input)
  const uses = nameUses(code)
  const plain = new Set(uses.filter((use) => use.open === undefined).map((use) => use.name))
  const defined = definedFunctionNames(code)
  return uses.flatMap(({ name, open }): Edit[] => {
    if (open === undefined || PERCENT_WORDS.has(name) || isFunctionName(name, vars, defined))
      return []
    if (!isValueName(name, vars) && !plain.has(name)) return []
    const close = closingIndex(code, open)
    const args = argumentsIn(code, code, open + 1, close < 0 ? code.length : close)
    return args.length === 1 ? [{ start: open, end: open, text: '*' }] : []
  })
}
