import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { evaluate, type EvaluationRuntime } from '../../src/sympy/evaluate.ts'

function fakeRuntime(outcome: { returnsProxy?: boolean; error?: Error }) {
  const released: string[] = []
  const releasable = (name: string) => ({ destroy: () => released.push(name) })
  const dict = Object.assign(() => releasable('namespace'), releasable('dict'))
  const proxyResult = releasable('result')
  // The fake implements only the calls evaluate makes, not the whole Pyodide surface
  const runtime = {
    globals: { get: () => dict },
    runPythonAsync: async () => {
      if (outcome.error) throw outcome.error
      return outcome.returnsProxy ? proxyResult : 2
    },
  } as unknown as EvaluationRuntime
  return { runtime, released: () => [...released].sort() }
}

describe('evaluate', () => {
  it('returns the printed result', async () => {
    const { runtime } = fakeRuntime({})
    assert.equal(await evaluate(runtime, '1 + 1'), '2')
  })

  it('releases the namespace and the dict proxy after a run', async () => {
    const { runtime, released } = fakeRuntime({})
    await evaluate(runtime, '1 + 1')
    assert.deepEqual(released(), ['dict', 'namespace'])
  })

  it('releases a destroyable result after a run', async () => {
    const { runtime, released } = fakeRuntime({ returnsProxy: true })
    await evaluate(runtime, 'f')
    assert.deepEqual(released(), ['dict', 'namespace', 'result'])
  })

  it('releases the namespace and the dict proxy when the run throws', async () => {
    const { runtime, released } = fakeRuntime({ error: new Error('NameError') })
    await assert.rejects(evaluate(runtime, 'bad'), { message: 'NameError' })
    assert.deepEqual(released(), ['dict', 'namespace'])
  })
})
