import type { PortHandlers, SympyPort } from './bridge.ts'
import type { SympyReply, SympyRequest } from './protocol.ts'

/** Starts the SymPy worker in the page's own origin, so the bridge can talk to it. */
export function workerPort(handlers: PortHandlers): SympyPort {
  const worker = new Worker(new URL('./sympy.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<SympyReply>) => handlers.onReply(event.data)
  worker.onerror = (event: ErrorEvent) => handlers.onCrash(event.message || 'worker failed')
  return {
    post: (request: SympyRequest) => worker.postMessage(request),
    terminate: () => worker.terminate(),
  }
}
