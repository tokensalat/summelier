import type { SympyReply, SympyRequest } from './protocol.ts'

export type SympyStatus =
  | { readonly status: 'loading' }
  | { readonly status: 'ready' }
  | { readonly status: 'failed'; readonly message: string }

/** One worker, as the bridge sees it. The browser Worker is adapted to this in workerPort.ts. */
export interface SympyPort {
  post(request: SympyRequest): void
  terminate(): void
}

export interface PortHandlers {
  readonly onReply: (reply: SympyReply) => void
  /** The worker itself failed, for example because its script did not load. */
  readonly onCrash: (message: string) => void
}

export interface SympyBridgeOptions {
  readonly createPort: (handlers: PortHandlers) => SympyPort
  readonly indexURL: string
  readonly timeoutMs: number
  readonly onStatusChange: (status: SympyStatus) => void
}

export interface SympyBridge {
  /** Starts loading, or starts again after a failure. Does nothing while a worker is up. */
  load(): void
  /** Evaluates code in SymPy. Rejects when SymPy is not ready, the code fails or time runs out. */
  run(code: string): Promise<string>
}

interface PendingRun {
  readonly resolve: (value: string) => void
  readonly reject: (error: Error) => void
  readonly timer: ReturnType<typeof setTimeout>
}

// The app starts loading on mount, so the bridge starts out as loading.
export function createSympyBridge(options: SympyBridgeOptions): SympyBridge {
  let status: SympyStatus = { status: 'loading' }
  let port: SympyPort | undefined
  // bumped whenever a worker is discarded, so replies from it are ignored
  let session = 0
  let loadId = -1
  let nextId = 0
  const runs = new Map<number, PendingRun>()

  const setStatus = (next: SympyStatus): void => {
    status = next
    options.onStatusChange(next)
  }

  function takeRun(id: number): PendingRun | undefined {
    const run = runs.get(id)
    if (run) {
      runs.delete(id)
      clearTimeout(run.timer)
    }
    return run
  }

  function rejectRuns(error: Error): void {
    for (const id of [...runs.keys()]) takeRun(id)?.reject(error)
  }

  function discardPort(): void {
    port?.terminate()
    port = undefined
    session++
  }

  function fail(message: string): void {
    discardPort()
    setStatus({ status: 'failed', message })
    rejectRuns(new Error(message))
  }

  function handleLoadReply(reply: SympyReply): void {
    if (reply.kind === 'loaded') setStatus({ status: 'ready' })
    else if (reply.kind === 'error') fail(reply.message)
  }

  function handleReply(reply: SympyReply): void {
    if (reply.id === loadId) return handleLoadReply(reply)
    if (reply.kind === 'loaded') return
    const run = takeRun(reply.id)
    if (reply.kind === 'result') run?.resolve(reply.value)
    else run?.reject(new Error(reply.message))
  }

  function open(): void {
    const current = ++session
    setStatus({ status: 'loading' })
    try {
      port = options.createPort({
        onReply: (reply) => {
          if (current === session) handleReply(reply)
        },
        onCrash: (message) => {
          if (current === session) fail(message)
        },
      })
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
      return
    }
    loadId = nextId++
    port.post({ kind: 'load', id: loadId, indexURL: options.indexURL })
  }

  // A worker stuck in a long calculation cannot be interrupted, so it is replaced.
  function restartAfterTimeout(id: number): void {
    takeRun(id)?.reject(new Error(`SymPy timed out after ${options.timeoutMs} ms`))
    discardPort()
    rejectRuns(new Error('SymPy was restarted'))
    open()
  }

  return {
    load(): void {
      if (port) return
      open()
    },
    run(code: string): Promise<string> {
      const current = status.status === 'ready' ? port : undefined
      if (!current) return Promise.reject(new Error('SymPy is not ready'))
      const id = nextId++
      return new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => restartAfterTimeout(id), options.timeoutMs)
        runs.set(id, { resolve, reject, timer })
        current.post({ kind: 'run', id, code })
      })
    },
  }
}
