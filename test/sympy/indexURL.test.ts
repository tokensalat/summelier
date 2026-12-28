import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { pyodideIndexURL } from '../../src/sympy/indexURL.ts'

describe('pyodideIndexURL', () => {
  it('serves Pyodide from the pyodide folder under the domain root', () => {
    assert.equal(pyodideIndexURL('/', 'https://app.test/'), 'https://app.test/pyodide/')
  })

  it('serves Pyodide under a sub-path base, whatever page is open', () => {
    assert.equal(
      pyodideIndexURL('/summelier/', 'https://app.test/summelier/graph/index.html'),
      'https://app.test/summelier/pyodide/',
    )
  })
})

describe('pyodideIndexURL without a trailing slash on the base', () => {
  it('still serves Pyodide inside the base folder', () => {
    assert.equal(
      pyodideIndexURL('/summelier', 'https://app.test/summelier/graph/index.html'),
      'https://app.test/summelier/pyodide/',
    )
  })
})
