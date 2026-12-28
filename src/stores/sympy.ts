import { defineStore } from 'pinia'
import { ref } from 'vue'
import { createSympyBridge, type SympyStatus } from '../sympy/bridge.ts'
import { pyodideIndexURL } from '../sympy/indexURL.ts'
import { workerPort } from '../sympy/workerPort.ts'

// a run longer than this is a hung SymPy; the worker is restarted and the run rejected
export const RUN_TIMEOUT_MS = 8_000
// the runtime and SymPy are about 17 MB; a slow mobile connection needs minutes, a stalled one should fail
const LOAD_TIMEOUT_MS = 180_000

export const useSympyStore = defineStore('sympy', () => {
  const status = ref<SympyStatus>({ status: 'loading' })
  const bridge = createSympyBridge({
    createPort: workerPort,
    indexURL: pyodideIndexURL(import.meta.env.BASE_URL, window.location.href),
    timeoutMs: RUN_TIMEOUT_MS,
    loadTimeoutMs: LOAD_TIMEOUT_MS,
    onStatusChange: (next) => {
      status.value = next
    },
  })
  return { status, load: bridge.load, run: bridge.run }
})
