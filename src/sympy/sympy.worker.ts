import { loadPyodide, type PyodideInterface } from 'pyodide'
import type { SympyReply, SympyRequest } from './protocol.ts'

let runtime: Promise<PyodideInterface> | undefined

function startRuntime(indexURL: string): Promise<PyodideInterface> {
  runtime ??= loadPyodide({ indexURL }).then(async (python) => {
    await python.loadPackage('sympy')
    return python
  })
  return runtime
}

function loadedRuntime(): Promise<PyodideInterface> {
  if (!runtime) throw new Error('SymPy is not loaded')
  return runtime
}

async function reply(request: SympyRequest): Promise<SympyReply> {
  if (request.kind === 'load') {
    await startRuntime(request.indexURL)
    return { kind: 'loaded', id: request.id }
  }
  const python = await loadedRuntime()
  // ponytail: Python results are stringified and their proxies left alive; destroy them once results get large
  const value = String(await python.runPythonAsync(request.code))
  return { kind: 'result', id: request.id, value }
}

self.onmessage = (event: MessageEvent<SympyRequest>) => {
  const request = event.data
  reply(request)
    .catch((error: unknown): SympyReply => ({
      kind: 'error',
      id: request.id,
      message: error instanceof Error ? error.message : String(error),
    }))
    .then((message) => self.postMessage(message))
}
