// A real SymPy for node tests: the Pyodide files the app serves, run the way sympy.worker.ts runs them.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadPyodide, type PyodideInterface } from 'pyodide'
import type { PyProxy } from 'pyodide/ffi'

const root = fileURLToPath(new URL('../..', import.meta.url))
const dir = fileURLToPath(new URL('../../public/pyodide/', import.meta.url))

async function start(attemptsLeft = 3): Promise<PyodideInterface> {
  try {
    // CI tests before it builds, so stage the files when they are not there yet
    if (!existsSync(`${dir}sympy-1.14.0-py3-none-any.whl`))
      execFileSync(process.execPath, ['scripts/fetch-pyodide.ts'], { cwd: root })
    const python = await loadPyodide({ indexURL: dir })
    await python.loadPackage('sympy', { messageCallback: () => undefined })
    await python.runPythonAsync('import sympy')
    return python
  } catch (error) {
    // test files run in parallel and may stage the files at the same moment
    if (attemptsLeft <= 1) throw error
    await new Promise((resolve) => setTimeout(resolve, 2000))
    return start(attemptsLeft - 1)
  }
}

let runtime: Promise<PyodideInterface> | undefined

/** Runs code in fresh globals and gives its last expression. */
export async function execute(code: string): Promise<unknown> {
  const python = await (runtime ??= start())
  const namespace: PyProxy = python.globals.get('dict')(python.globals)
  try {
    return (await python.runPythonAsync(code, { globals: namespace })) as unknown
  } finally {
    namespace.destroy()
  }
}

/** As `execute`, for code whose last expression must be a Python str. */
export async function runPython(code: string): Promise<string> {
  const result = await execute(code)
  assert.equal(typeof result, 'string', 'the last expression of the code must be a str')
  return result as string
}
