/** Pyodide marks the errors that leave the interpreter unusable; every later run would fail. */
export function isFatalPyodideError(error: unknown): boolean {
  return (
    error instanceof Error && 'pyodide_fatal_error' in error && error.pyodide_fatal_error === true
  )
}
