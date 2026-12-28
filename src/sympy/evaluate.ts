import type { PyodideInterface } from 'pyodide'
import type { PyProxy } from 'pyodide/ffi'
import { isDestroyable, type Destroyable } from './destroyable.ts'

export type EvaluationRuntime = Pick<PyodideInterface, 'globals' | 'runPythonAsync'>

// Each run works on a copy of the shared globals, so its variables never reach the next run.
export async function evaluate(runtime: EvaluationRuntime, code: string): Promise<string> {
  const dictFactory: Destroyable & ((globals: PyProxy) => PyProxy) = runtime.globals.get('dict')
  const namespace = dictFactory(runtime.globals)
  try {
    const result: unknown = await runtime.runPythonAsync(code, { globals: namespace })
    try {
      return String(result)
    } finally {
      if (isDestroyable(result)) result.destroy()
    }
  } finally {
    namespace.destroy()
    dictFactory.destroy()
  }
}
