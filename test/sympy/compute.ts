import assert from 'node:assert/strict'
import type { Vars } from '../../src/engine.ts'
import { programFor } from '../../src/sympy/program.ts'
import { sympyTreeOf } from '../../src/sympy/tree.ts'
import { runPython } from './pyodide.ts'

export interface Computed {
  declined: boolean
  zero?: boolean
  long?: boolean
  numeric?: string
  symbolic?: string
  tex?: string
}

export function codeFor(input: string, vars: Vars = {}): string {
  const tree = sympyTreeOf(input, vars)
  assert.ok(tree, `${input} must convert`)
  return programFor(tree, [])
}

export const compute = async (input: string, vars: Vars = {}): Promise<Computed> =>
  JSON.parse(await runPython(codeFor(input, vars))) as Computed

export function close(actual: string | undefined, want: number, tolerance = 1e-12) {
  assert.ok(
    actual !== undefined &&
      actual !== '' &&
      Math.abs(Number(actual) - want) <= tolerance * Math.abs(want),
    `${actual} is not ${want}`,
  )
}
