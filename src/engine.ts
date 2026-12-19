import algebrite from 'algebrite'
import { equal, evaluate, isSymbolNode, parse, type MathNode } from 'mathjs'

/** Defined names → expression string (already fully expanded). */
export type Vars = Record<string, string>

export interface Entry {
  input: string
  inputTex: string
  numeric: string
  symbolic: string
  symbolicTex: string
  error?: string
}

export type Result = Omit<Entry, 'input' | 'error'> & { define?: { name: string; expr: string } }

// math.js is the only parser and owns variables; Algebrite just gets cleaned strings.
const str = (n: MathNode) => n.toString({ parenthesis: 'all' })

function cas(script: string): string {
  algebrite.run('clearall') // Algebrite keeps global state; never let it accumulate
  const out = algebrite.run(script)
  if (out.startsWith('Stop:')) throw new Error(out.slice(5).trim())
  return out
}

function expand(node: MathNode, vars: Vars): MathNode {
  return node.transform((n, path) =>
    isSymbolNode(n) && path !== 'fn' && Object.hasOwn(vars, n.name)
      ? parse(`(${vars[n.name]})`)
      : n,
  )
}

const isConstant = (name: string) => {
  try {
    evaluate(name)
    return true
  } catch {
    return false
  }
}

function unknowns(...nodes: MathNode[]): string[] {
  const names = new Set<string>()
  for (const node of nodes)
    node.traverse((n, path) => {
      if (isSymbolNode(n) && path !== 'fn' && !isConstant(n.name)) names.add(n.name)
    })
  return [...names]
}

function describe(node: MathNode, inputTex: string): Result {
  let numeric = ''
  try {
    numeric = String(node.evaluate())
  } catch {
    // free variables: no numeric value, symbolic result still useful
  }
  const src = str(node)
  return {
    inputTex,
    numeric,
    symbolic: cas(`simplify(${src})`),
    symbolicTex: cas(`printlatex(simplify(${src}))`),
  }
}

function define(name: string, rhs: string, vars: Vars): Result {
  const node = expand(parse(rhs), vars)
  if (unknowns(node).includes(name)) throw new Error(`${name} is defined in terms of itself`)
  return {
    ...describe(node, `${name} = ${parse(rhs).toTex()}`),
    define: { name, expr: str(node) },
  }
}

function solve(lhs: string, rhs: string, vars: Vars, store: boolean): Result {
  const [l, r] = [expand(parse(lhs), vars), expand(parse(rhs), vars)]
  const inputTex = `${parse(lhs).toTex()} = ${parse(rhs).toTex()}`
  const free = unknowns(l, r)
  if (!free.length) {
    const ok = String(equal(l.evaluate(), r.evaluate()))
    return { inputTex, numeric: '', symbolic: ok, symbolicTex: `\\text{${ok}}` }
  }
  if (free.length > 1) throw new Error(`Can't solve for several unknowns (${free.join(', ')})`)
  const [v] = free
  const roots = `roots((${str(l)}) - (${str(r)}), ${v})`
  const tex = cas(`printlatex(${roots})`)
  // several roots print as a one-row bmatrix: split them back out
  const row = /^\\begin\{bmatrix\}\s*(.*?)\s*\\end\{bmatrix\}$/s
    .exec(tex)?.[1]
    .split(/\s*&\s*/) ?? [tex]
  const sol = cas(roots)
  return {
    inputTex,
    numeric: '',
    // a single root can also be stored as the unknown's value
    define: store && row.length === 1 ? { name: v, expr: str(parse(sol)) } : undefined,
    symbolic: `${v} = ${sol}`,
    symbolicTex: row.length > 1 ? `${v} \\in \\{ ${row.join(',\\ ')} \\}` : `${v} = ${row[0]}`,
  }
}

/**
 * One input line, one rule for "=": a plain name on the left defines it,
 * anything else is an equation (checked if closed, solved if it has one unknown).
 */
export function calculate(input: string, vars: Vars, storeSolutions = false): Result {
  const sides = input.split(/(?<![=<>!])=(?!=)/)
  if (sides.length > 2) throw new Error('Only one "=" allowed')
  if (sides.length === 1) {
    const node = expand(parse(input), vars)
    return describe(node, parse(input).toTex())
  }
  const [lhs, rhs] = sides
  return /^\s*[A-Za-z_]\w*\s*$/.test(lhs)
    ? define(lhs.trim(), rhs, vars)
    : solve(lhs, rhs, vars, storeSolutions)
}
