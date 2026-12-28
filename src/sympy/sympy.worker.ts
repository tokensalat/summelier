import { loadPyodide, type PyodideInterface } from 'pyodide'
import type { PyProxy } from 'pyodide/ffi'
import { isFatalPyodideError } from './fatal.ts'
import type { SympyReply, SympyRequest } from './protocol.ts'

let runtime: Promise<PyodideInterface> | undefined

function startRuntime(indexURL: string): Promise<PyodideInterface> {
  runtime ??= loadPyodide({ indexURL }).then(async (python) => {
    await python.loadPackage('sympy')
    // loadPackage can skip a wheel that failed to download without throwing, so prove the import works
    await python.runPythonAsync('import sympy')
    return python
  })
  return runtime
}

function loadedRuntime(): Promise<PyodideInterface> {
  if (!runtime) throw new Error('SymPy is not loaded')
  return runtime
}

// Only a Python object converted to JS, a PyProxy, holds memory that has to be released
function isDestroyable(value: unknown): value is { destroy(): void } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'destroy' in value &&
    typeof value.destroy === 'function'
  )
}

// Each run works on a copy of the shared globals, so its variables never reach the next run.
async function evaluate(python: PyodideInterface, code: string): Promise<string> {
  const namespace: PyProxy = python.globals.get('dict')(python.globals)
  try {
    const result: unknown = await python.runPythonAsync(code, { globals: namespace })
    try {
      return String(result)
    } finally {
      if (isDestroyable(result)) result.destroy()
    }
  } finally {
    namespace.destroy()
  }
}

async function reply(request: SympyRequest): Promise<SympyReply> {
  if (request.kind === 'load') {
    await startRuntime(request.indexURL)
    return { kind: 'loaded', id: request.id }
  }
  const python = await loadedRuntime()
  return { kind: 'result', id: request.id, value: await evaluate(python, request.code) }
}

self.onmessage = (event: MessageEvent<SympyRequest>) => {
  const request = event.data
  reply(request)
    .catch((error: unknown): SympyReply => {
      const message = error instanceof Error ? error.message : String(error)
      return isFatalPyodideError(error)
        ? { kind: 'fatal', id: request.id, message }
        : { kind: 'error', id: request.id, message }
    })
    .then((message) => self.postMessage(message))
}
