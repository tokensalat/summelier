import { loadPyodide, type PyodideInterface } from 'pyodide'
import type { SympyReply, SympyRequest } from './protocol.ts'
import { evaluate } from './evaluate.ts'
import { WARM_UP } from './program.ts'
import { serveRequest } from './workerMessage.ts'

let runtime: Promise<PyodideInterface> | undefined

function startRuntime(indexURL: string): Promise<PyodideInterface> {
  runtime ??= loadPyodide({ indexURL }).then(async (python) => {
    await python.loadPackage('sympy')
    // loadPackage can skip a wheel that failed to download without throwing, so prove the import works
    try {
      await python.runPythonAsync('import sympy')
    } catch (error) {
      throw new Error('the SymPy package could not be downloaded', { cause: error })
    }
    // the first run is slow; the warm-up pays that cost before the page is told SymPy is loaded
    await python.runPythonAsync(WARM_UP)
    return python
  })
  // a failed load is not cached, so Retry starts it again
  runtime.catch(() => {
    runtime = undefined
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
  return { kind: 'result', id: request.id, value: await evaluate(python, request.code) }
}

self.onmessage = (event: MessageEvent<SympyRequest>) =>
  serveRequest(
    event.data,
    reply,
    (message) => self.postMessage(message),
    (error) => self.reportError(error),
  )
