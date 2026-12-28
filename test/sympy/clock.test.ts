import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WARM_UP } from '../../src/sympy/program.ts'
import { codeFor, type Computed } from './compute.ts'
import { execute, runPython } from './pyodide.ts'

// its own file, so its own process: this is the first run after the warm-up
test('a clock running 3x fast does not lose the first simplification', async () => {
  await execute(WARM_UP)
  await execute(`
import time
time.real_monotonic = time.monotonic
start = time.monotonic()
time.monotonic = lambda: start + 3 * (time.real_monotonic() - start)
`)
  try {
    const result = JSON.parse(await runPython(codeFor('sin(x)^2+cos(x)^2'))) as Computed
    assert.equal(result.symbolic, '1')
  } finally {
    await execute('import time\ntime.monotonic = time.real_monotonic')
  }
})
