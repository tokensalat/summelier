import { defineStore } from 'pinia'
import { ref } from 'vue'
import { createSympyBridge, type SympyStatus } from '../sympy/bridge.ts'
import { pyodideIndexURL } from '../sympy/indexURL.ts'
import { workerPort } from '../sympy/workerPort.ts'

const RUN_TIMEOUT_MS = 30_000

export const useSympyStore = defineStore('sympy', () => {
  const status = ref<SympyStatus>({ status: 'loading' })
  const bridge = createSympyBridge({
    createPort: workerPort,
    indexURL: pyodideIndexURL(import.meta.env.BASE_URL, window.location.href),
    timeoutMs: RUN_TIMEOUT_MS,
    onStatusChange: (next) => {
      status.value = next
    },
  })
  return { status, load: bridge.load, run: bridge.run }
})
