import { argumentsIn, closingIndex, isCommandName, maskCode } from './cas.ts'
import { isReservedTrigName, isTrigName } from './degrees.ts'
import { builtin, funcOf, functionHead, hasEquation, splitAtEquals, type Vars } from './engine.ts'
import { hasEngineValue, isEngineFunction, isUnitName, NO_BOUND } from './mathjson.ts'
import type { Edit } from './percent.ts'

// words that read as operators or conversions, not names: `7 % of(3)` is a modulo and `5 cm in(mm)` a conversion
const NOT_PRODUCT_NAMES: ReadonlySet<string> = new Set(['of', 'off', 'in', 'to', 'mod'])

// a name or a number, read whole: a name glued to a number is a number, then a name, so 2x is a product;
// `@` marks a unit, so @m is one name. A name after a dot belongs to another name and is no name here.
const TOKEN = /(?<![A-Za-z_.])(@?[A-Za-z_]\w*)|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g

const CALL_OPEN = /\s*\(/y

interface NameUse {
  readonly name: string
  readonly start: number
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
    const open = call === null ? undefined : end + call[0].length - 1
    return [{ name, start: match.index, open }]
  })
}

/**
 * The functions the input defines, `f` in `f(x) = x^2`, as the engine reads a head, and the spans of their left
 * sides: a parameter written there is no plain use of its name elsewhere in the input.
 */
function definitionHeads(code: string): DefinitionHeads {
  const names = new Set<string>()
  const spans: Span[] = []
  for (const match of code.matchAll(/[^;\n]+/g)) {
    if (!hasEquation(match[0])) continue
    const lhs = splitAtEquals(match[0])[0]
    const head = functionHead(lhs)
    if (!head) continue
    names.add(head.name)
    spans.push([match.index, match.index + lhs.length])
  }
  return { names, spans }
}

type Span = readonly [from: number, to: number]
interface DefinitionHeads {
  readonly names: ReadonlySet<string>
  readonly spans: readonly Span[]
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
 * A name the calculator reads as a call however it is used: a function, a command, or a function the input defines.
 * A value of that name wins over a Compute Engine function, as N and D are, but not over a math.js function.
 */
function isFunctionName(name: string, vars: Vars, defined: ReadonlySet<string>): boolean {
  return (
    defined.has(name) ||
    funcOf(vars, name) !== undefined ||
    builtin(name) ||
    isCommandName(name) ||
    isTrigName(name) ||
    isReservedTrigName(name) ||
    (!isValueName(name, vars) && isEngineFunction(name))
  )
}

/**
 * The edits that make a name written before one bracket a product, as `x(x+1)` reads `x*(x+1)`. A name is a value
 * when vars or the input use it as one; a name the input never uses plainly stays a call, as `f(5)` does.
 */
export function impliedProductEdits(input: string, vars: Vars): Edit[] {
  const code = maskCode(input)
  const uses = nameUses(code)
  const heads = definitionHeads(code)
  const inHead = (start: number) => heads.spans.some(([from, to]) => from <= start && start < to)
  const plain = new Set(
    uses.filter((use) => use.open === undefined && !inHead(use.start)).map((use) => use.name),
  )
  return uses.flatMap(({ name, open }): Edit[] => {
    if (open === undefined || NOT_PRODUCT_NAMES.has(name)) return []
    if (isFunctionName(name, vars, heads.names)) return []
    if (!isValueName(name, vars) && !plain.has(name)) return []
    const close = closingIndex(code, open)
    const args = argumentsIn(code, code, open + 1, close < 0 ? code.length : close)
    return args.length === 1 ? [{ start: open, end: open, text: '*' }] : []
  })
}
