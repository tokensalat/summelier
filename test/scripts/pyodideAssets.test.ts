import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  cdnFileUrl,
  isChecksumOf,
  packageClosure,
  staleFiles,
  type PyodideLock,
  withRetries,
} from '../../scripts/pyodide-assets.ts'

const lock: PyodideLock = {
  packages: {
    sympy: { file_name: 'sympy.whl', sha256: 'a', depends: ['mpmath'], version: '1.14.0' },
    mpmath: { file_name: 'mpmath.whl', sha256: 'b', depends: [], version: '1.4.1' },
    micropip: { file_name: 'micropip.whl', sha256: 'c', depends: [], version: '0.11.1' },
    other: { file_name: 'other.whl', sha256: 'd', depends: ['mpmath'], version: '1.0.0' },
  },
}

describe('packageClosure', () => {
  it('returns the package and its dependencies, and nothing unrelated', () => {
    const names = packageClosure(lock, ['sympy']).map((entry) => entry.file_name)

    assert.deepEqual(names.sort(), ['mpmath.whl', 'sympy.whl'])
  })

  it('lists a dependency shared by two requested packages once', () => {
    const names = packageClosure(lock, ['sympy', 'other']).map((entry) => entry.file_name)

    assert.deepEqual(names.sort(), ['mpmath.whl', 'other.whl', 'sympy.whl'])
  })

  it('rejects a package the lock file does not know', () => {
    assert.throws(() => packageClosure(lock, ['nope']), /nope/)
  })
})

describe('isChecksumOf', () => {
  const abc = new TextEncoder().encode('abc')
  const abcSha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'

  it('accepts bytes whose sha256 matches the locked value', () => {
    assert.equal(isChecksumOf(abc, abcSha256), true)
  })

  it('rejects bytes that differ from the locked value', () => {
    assert.equal(isChecksumOf(new TextEncoder().encode('abd'), abcSha256), false)
  })
})

describe('cdnFileUrl', () => {
  it('points at the pinned Pyodide release on jsDelivr', () => {
    assert.equal(
      cdnFileUrl('314.0.8', 'sympy-1.14.0-py3-none-any.whl'),
      'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/sympy-1.14.0-py3-none-any.whl',
    )
  })
})

describe('staleFiles', () => {
  it('lists the files present that the expected set does not name', () => {
    assert.deepEqual(staleFiles(['a.whl', 'old.whl', 'b.whl.part'], ['a.whl']), [
      'old.whl',
      'b.whl.part',
    ])
  })

  it('lists nothing when every present file is expected', () => {
    assert.deepEqual(staleFiles(['a.whl'], ['a.whl', 'b.whl']), [])
  })
})

describe('withRetries', () => {
  it('returns the first success without retrying', async () => {
    let calls = 0
    const value = await withRetries(3, async () => {
      calls++
      return 'ok'
    })

    assert.equal(value, 'ok')
    assert.equal(calls, 1)
  })

  it('retries after a failure and returns the later success', async () => {
    let calls = 0
    const value = await withRetries(3, async () => {
      calls++
      if (calls < 3) throw new Error('network')
      return 'ok'
    })

    assert.equal(value, 'ok')
    assert.equal(calls, 3)
  })

  it('gives up after the attempts with the last error', async () => {
    let calls = 0
    await assert.rejects(
      withRetries(2, async () => {
        calls++
        throw new Error(`failure ${calls}`)
      }),
      /failure 2/,
    )
    assert.equal(calls, 2)
  })
})
