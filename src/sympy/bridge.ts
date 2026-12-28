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
  /** Longest one run may take, counted from the moment it is sent to the worker. */
  readonly timeoutMs: number
  /** Longest the runtime may take to download and start before loading fails. */
  readonly loadTimeoutMs: number
  readonly onStatusChange: (status: SympyStatus) => void
}

export interface SympyBridge {
  /** Starts loading, or starts again after a failure. Does nothing while a worker is up. */
  load(): void
  /** Evaluates code in SymPy. Rejects when SymPy is not ready, the code fails or time runs out. */
  run(code: string): Promise<string>
}

interface PendingRun {
  readonly id: number
  readonly code: string
  readonly resolve: (value: string) => void
  readonly reject: (error: Error) => void
  timer?: ReturnType<typeof setTimeout>
}

// The app starts loading on mount, so the bridge starts out as loading.
export function createSympyBridge(options: SympyBridgeOptions): SympyBridge {
  let status: SympyStatus = { status: 'loading' }
  let port: SympyPort | undefined
  // bumped whenever a worker is discarded, so replies from it are ignored
  let session = 0
  let loadId = -1
  let loadTimer: ReturnType<typeof setTimeout> | undefined
  let nextId = 0
  // the one run the worker is evaluating, and the runs waiting their turn behind it
  let sent: PendingRun | undefined
  const queued: PendingRun[] = []

  const setStatus = (next: SympyStatus): void => {
    status = next
    options.onStatusChange(next)
  }

  function endSent(): PendingRun | undefined {
    const run = sent
    sent = undefined
    clearTimeout(run?.timer)
    return run
  }

  function takeSent(id: number): PendingRun | undefined {
    return sent?.id === id ? endSent() : undefined
  }

  function rejectQueued(error: Error): void {
    for (const run of queued.splice(0)) run.reject(error)
  }

  function rejectAll(error: Error): void {
    endSent()?.reject(error)
    rejectQueued(error)
  }

  function discardPort(): void {
    clearTimeout(loadTimer)
    port?.terminate()
    port = undefined
    session++
  }

  function fail(message: string): void {
    discardPort()
    setStatus({ status: 'failed', message })
    rejectAll(new Error(message))
  }

  // A worker stuck in a long calculation, or one with a fatal error, cannot be reused: replace it.
  function restartWorker(error: Error): void {
    endSent()?.reject(error)
    rejectQueued(new Error('SymPy was restarted'))
    discardPort()
    open()
  }

  function sendNext(): void {
    if (sent || !port) return
    const next = queued.shift()
    if (!next) return
    sent = next
    next.timer = setTimeout(
      () => restartWorker(new Error(`SymPy timed out after ${options.timeoutMs} ms`)),
      options.timeoutMs,
    )
    port.post({ kind: 'run', id: next.id, code: next.code })
  }

  function handleLoadReply(reply: SympyReply): void {
    if (reply.kind === 'loaded') {
      clearTimeout(loadTimer)
      setStatus({ status: 'ready' })
    } else if (reply.kind === 'error' || reply.kind === 'fatal') {
      fail(reply.message)
    }
  }

  function handleRunReply(reply: SympyReply): void {
    if (reply.kind === 'fatal') return restartWorker(new Error(reply.message))
    if (reply.kind === 'loaded') return
    const run = takeSent(reply.id)
    if (!run) return
    if (reply.kind === 'result') run.resolve(reply.value)
    else run.reject(new Error(reply.message))
    sendNext()
  }

  function handleReply(reply: SympyReply): void {
    if (reply.id === loadId) handleLoadReply(reply)
    else handleRunReply(reply)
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
    loadTimer = setTimeout(
      () => fail(`SymPy did not load within ${options.loadTimeoutMs / 1000} s`),
      options.loadTimeoutMs,
    )
    port.post({ kind: 'load', id: loadId, indexURL: options.indexURL })
  }

  return {
    load(): void {
      if (port) return
      open()
    },
    run(code: string): Promise<string> {
      if (status.status !== 'ready') return Promise.reject(new Error('SymPy is not ready'))
      return new Promise<string>((resolve, reject) => {
        queued.push({ id: nextId++, code, resolve, reject })
        sendNext()
      })
    },
  }
}
