import { afterEach, describe, expect, it, vi } from 'vitest'
import { RUN_TIMEOUT_MS } from '../../src/stores/sympy.ts'
import { WARM_UP } from '../../src/sympy/program.ts'
import type { SympyRequest } from '../../src/sympy/protocol.ts'

const events = vi.hoisted(() => [] as string[])
vi.mock('pyodide', () => ({
  loadPyodide: async () => ({
    loadPackage: async () => {},
    runPythonAsync: async (code: string) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      events.push(code)
    },
  }),
}))

afterEach(() => {
  vi.restoreAllMocks()
  self.onmessage = null
})

describe('SymPy worker warm-up', () => {
  it('runs WARM_UP before it replies loaded', async () => {
    vi.spyOn(self, 'postMessage').mockImplementation((message) => {
      events.push((message as unknown as { kind: string }).kind)
    })
    await import('../../src/sympy/sympy.worker.ts')
    const handle = self.onmessage as unknown as (event: MessageEvent<SympyRequest>) => Promise<void>
    await handle(new MessageEvent('message', { data: { kind: 'load', id: 1, indexURL: '/' } }))

    expect(events.slice(-2)).toEqual([WARM_UP, 'loaded'])
  })

  it('limits a run to 8 s', () => {
    expect(RUN_TIMEOUT_MS).toBe(8000)
  })
})
