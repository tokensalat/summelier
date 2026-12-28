import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SympyReply, SympyRequest } from '../../src/sympy/protocol.ts'

const python = vi.hoisted(() => ({
  loadPackage: vi.fn(async () => {}),
  runPythonAsync: vi.fn(async () => {}),
}))
vi.mock('pyodide', () => ({ loadPyodide: async () => python }))

// What Pyodide throws when the sympy wheel never arrived: loadPackage resolves, the import fails.
const TRACEBACK = [
  'Traceback (most recent call last):',
  '  File "/lib/python314.zip/_pyodide/_base.py", line 597, in eval_code_async',
  '    await CodeRunner(',
  '  File "<exec>", line 1, in <module>',
  "ModuleNotFoundError: No module named 'sympy'",
  "The module 'sympy' is included in the Pyodide distribution, but it is not installed.",
  'You can install it by calling:',
  '  await micropip.install("sympy") in Python, or',
  '  await pyodide.loadPackage("sympy") in JavaScript',
  'See https://pyodide.org/en/stable/usage/loading-packages.html for more details.',
].join('\n')

async function loadReply(): Promise<SympyReply> {
  const post = vi.spyOn(self, 'postMessage').mockImplementation(() => {})
  await import('../../src/sympy/sympy.worker.ts')
  const handle = self.onmessage as unknown as (event: MessageEvent<SympyRequest>) => Promise<void>
  await handle(new MessageEvent('message', { data: { kind: 'load', id: 3, indexURL: '/' } }))
  return post.mock.calls[0][0] as SympyReply
}

beforeEach(() => {
  // the worker caches its runtime, so every test needs a fresh copy of the module
  vi.resetModules()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  self.onmessage = null
})

describe('SymPy worker load', () => {
  it('reports a failed import of sympy as one short line, not a Python traceback', async () => {
    python.runPythonAsync.mockRejectedValueOnce(new Error(TRACEBACK))

    const reply = await loadReply()

    expect(reply).toMatchObject({ kind: 'error', id: 3 })
    const { message } = reply as Extract<SympyReply, { kind: 'error' }>
    expect(message).not.toMatch(/Traceback|micropip|\n/)
    expect(message).toMatch(/sympy/i)
    expect(message.length).toBeLessThanOrEqual(100)
  })

  it('replies loaded when sympy imports', async () => {
    expect(await loadReply()).toEqual({ kind: 'loaded', id: 3 })
  })
})
