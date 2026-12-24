import {
  evaluate,
  isFunctionAssignmentNode,
  isSingleLetterUnit,
  isSymbolNode,
  isUnit,
  parse,
  SymbolNode,
  UNIT_MARK,
} from './math.ts'
import { NO_BOUND, type Bound } from './mathjson.ts'
import type { Vars } from './engine.ts'

/** Names that are never shadowed: a plain variable or result reads every bare letter as a unit. */
const NOTHING_SHADOWED = (): boolean => false

/**
 * Before @ was written, a bare letter was a unit unless a function body had a variable of that name,
 * since the body was expanded when it was defined. A function body's `shadowed` names keep their meaning.
 */
function markedText(text: string, bound: Bound, shadowed: (name: string) => boolean): string {
  let changed = false
  const marked = parse(text).transform((node, path) => {
    if (!isSymbolNode(node) || path === 'fn' || bound.has(node.name) || shadowed(node.name))
      return node
    if (!isSingleLetterUnit(node.name)) return node
    changed = true
    return new SymbolNode(UNIT_MARK + node.name)
  })
  return changed ? marked.toString() : text
}

const isFunctionText = (text: string): boolean => isFunctionAssignmentNode(parse(text))

/** A stored variable's text: a function's body is marked around its parameters and other variables. */
function markedVariable(text: string, vars: Vars): string {
  const node = parse(text)
  if (!isFunctionAssignmentNode(node)) return markedText(text, NO_BOUND, NOTHING_SHADOWED)
  const shadowed = (name: string) => Object.hasOwn(vars, name) && !isFunctionText(vars[name])
  return markedText(text, new Set(node.params), shadowed)
}

const readsAsUnit = (text: string): boolean => {
  try {
    return isUnit(evaluate(text))
  } catch {
    return false
  }
}

/** A shown result with its letters marked, only when the marked text reads as a unit; any other result stays. */
function markedResult(text: string): string {
  try {
    const marked = markedText(text, NO_BOUND, NOTHING_SHADOWED)
    return marked !== text && readsAsUnit(marked) ? marked : text
  } catch {
    return text
  }
}

/** Saved variables, results and ans with their single-letter units marked. */
export function markSavedUnits<
  Result extends { ans?: string; numeric: string; symbolic: string },
>(state: { history: Result[]; vars: Vars }): { history: Result[]; vars: Vars } {
  const { history, vars } = state
  return {
    history: history.map((entry) => ({
      ...entry,
      ...(entry.ans ? { ans: markedText(entry.ans, NO_BOUND, NOTHING_SHADOWED) } : {}),
      numeric: markedResult(entry.numeric),
      symbolic: markedResult(entry.symbolic),
    })),
    vars: Object.fromEntries(
      Object.entries(vars).map(([name, text]) => [name, markedVariable(text, vars)]),
    ),
  }
}
