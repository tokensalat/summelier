import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isFatalPyodideError } from '../../src/sympy/fatal.ts'

describe('isFatalPyodideError', () => {
  it('recognises an error Pyodide flags as fatal', () => {
    assert.equal(
      isFatalPyodideError(Object.assign(new Error('abort'), { pyodide_fatal_error: true })),
      true,
    )
  })

  it('leaves an ordinary Python error alone', () => {
    assert.equal(isFatalPyodideError(new Error('ZeroDivisionError')), false)
  })

  it('treats a thrown non-error value as not fatal', () => {
    assert.equal(isFatalPyodideError('boom'), false)
  })
})
