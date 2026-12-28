import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isDestroyable } from '../../src/sympy/destroyable.ts'

describe('isDestroyable', () => {
  it('accepts a Python object proxy with a destroy method', () => {
    assert.equal(isDestroyable({ destroy: () => {} }), true)
  })

  it('accepts a callable proxy, such as a Python function or class', () => {
    const callableProxy = Object.assign(() => {}, { destroy: () => {} })
    assert.equal(isDestroyable(callableProxy), true)
  })

  it('rejects a plain function with no destroy method', () => {
    assert.equal(
      isDestroyable(() => {}),
      false,
    )
  })

  it('rejects an object whose destroy is not a function', () => {
    assert.equal(isDestroyable({ destroy: 'later' }), false)
  })

  it('rejects an object with no destroy method', () => {
    assert.equal(isDestroyable({ value: 1 }), false)
  })

  it('rejects null, undefined and primitives', () => {
    for (const value of [null, undefined, 0, '', 'text', true]) {
      assert.equal(isDestroyable(value), false, String(value))
    }
  })
})
