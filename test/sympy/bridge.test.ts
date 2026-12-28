import { describe, it, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  createSympyBridge,
  type PortHandlers,
  type SympyPort,
  type SympyStatus,
} from '../../src/sympy/bridge.ts'
import type { SympyReply, SympyRequest } from '../../src/sympy/protocol.ts'

const INDEX_URL = 'https://example.test/pyodide/'
const TIMEOUT_MS = 20
const LOAD_TIMEOUT_MS = 50

// Stands in for the worker: the test decides what the worker says back.
class FakePort implements SympyPort {
  readonly sent: SympyRequest[] = []
  terminated = false
  private readonly handlers: PortHandlers

  constructor(handlers: PortHandlers) {
    this.handlers = handlers
  }

  post(request: SympyRequest): void {
    this.sent.push(request)
  }

  terminate(): void {
    this.terminated = true
  }

  reply(reply: SympyReply): void {
    this.handlers.onReply(reply)
  }

  crash(message: string): void {
    this.handlers.onCrash(message)
  }
}

interface SetupOverrides {
  readonly timeoutMs?: number
  readonly loadTimeoutMs?: number
}

function setup(overrides: SetupOverrides = {}) {
  const ports: FakePort[] = []
  const statuses: SympyStatus[] = []
  const bridge = createSympyBridge({
    createPort: (handlers) => {
      const port = new FakePort(handlers)
      ports.push(port)
      return port
    },
    indexURL: INDEX_URL,
    timeoutMs: overrides.timeoutMs ?? TIMEOUT_MS,
    loadTimeoutMs: overrides.loadTimeoutMs ?? LOAD_TIMEOUT_MS,
    onStatusChange: (status) => statuses.push(status),
  })
  return { bridge, ports, statuses, latest: () => statuses.at(-1) }
}

const loadIdOf = (port: FakePort | undefined): number => {
  const request = port?.sent[0]
  if (request?.kind !== 'load') throw new Error('expected a load request first')
  return request.id
}

const runIdOf = (port: FakePort, index: number): number => {
  const request = port.sent[index]
  if (request?.kind !== 'run') throw new Error('expected a run request')
  return request.id
}

// Brings a fresh bridge to ready on its first worker.
function readyBridge(overrides: SetupOverrides = {}) {
  const harness = setup(overrides)
  harness.bridge.load()
  const [port] = harness.ports
  port?.reply({ kind: 'loaded', id: loadIdOf(port) })
  return { ...harness, port: port as FakePort }
}

const PENDING = Symbol('pending')

// The promise's value or error, or PENDING when it has not settled yet.
async function outcomeOf(promise: Promise<string>): Promise<string | Error | typeof PENDING> {
  const outcome = promise.then(
    (value: string) => value,
    (error: unknown) => error as Error,
  )
  return Promise.race([
    outcome,
    new Promise<typeof PENDING>((resolve) => setImmediate(resolve, PENDING)),
  ])
}

describe('SympyBridge loading', () => {
  it('asks the worker to load Pyodide from the given index URL', () => {
    const { bridge, ports } = setup()

    bridge.load()

    assert.equal(ports.length, 1)
    assert.equal(ports[0]?.sent[0]?.kind, 'load')
    assert.equal((ports[0]?.sent[0] as Extract<SympyRequest, { kind: 'load' }>).indexURL, INDEX_URL)
  })

  it('is loading until the worker reports the load, then ready', () => {
    const { bridge, ports, latest } = setup()
    bridge.load()

    assert.deepEqual(latest(), { status: 'loading' })
    ports[0]?.reply({ kind: 'loaded', id: loadIdOf(ports[0]) })

    assert.deepEqual(latest(), { status: 'ready' })
  })

  it('fails with the worker message and frees the worker when loading errors', () => {
    const { bridge, ports, latest } = setup()
    bridge.load()

    ports[0]?.reply({ kind: 'error', id: loadIdOf(ports[0]), message: 'no wasm' })

    assert.deepEqual(latest(), { status: 'failed', message: 'no wasm' })
    assert.equal(ports[0]?.terminated, true)
  })

  it('fails when the worker reports a fatal error while loading', () => {
    const { bridge, ports, latest } = setup()
    bridge.load()

    ports[0]?.reply({ kind: 'fatal', id: loadIdOf(ports[0]), message: 'abort' })

    assert.deepEqual(latest(), { status: 'failed', message: 'abort' })
    assert.equal(ports[0]?.terminated, true)
  })

  it('fails when the worker itself crashes before it is ready', () => {
    const { bridge, ports, latest } = setup()
    bridge.load()

    ports[0]?.crash('script error')

    assert.deepEqual(latest(), { status: 'failed', message: 'script error' })
    assert.equal(ports[0]?.terminated, true)
  })

  it('fails without a worker when the environment cannot create one', () => {
    const statuses: SympyStatus[] = []
    const bridge = createSympyBridge({
      createPort: () => {
        throw new Error('Worker is not defined')
      },
      indexURL: INDEX_URL,
      timeoutMs: TIMEOUT_MS,
      loadTimeoutMs: LOAD_TIMEOUT_MS,
      onStatusChange: (status) => statuses.push(status),
    })

    bridge.load()

    assert.deepEqual(statuses.at(-1), { status: 'failed', message: 'Worker is not defined' })
  })

  it('starts only one worker while loading or after it is ready', () => {
    const { bridge, ports } = setup()

    bridge.load()
    bridge.load()
    ports[0]?.reply({ kind: 'loaded', id: loadIdOf(ports[0]) })
    bridge.load()

    assert.equal(ports.length, 1)
  })

  it('starts a fresh worker when retried after a failure', () => {
    const { bridge, ports, latest } = setup()
    bridge.load()
    ports[0]?.crash('script error')

    bridge.load()

    assert.equal(ports.length, 2)
    assert.deepEqual(latest(), { status: 'loading' })
  })

  it('fails when loading does not finish within the load timeout', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { bridge, ports, latest } = setup({ loadTimeoutMs: 1000 })
    bridge.load()

    t.mock.timers.tick(999)
    assert.deepEqual(latest(), { status: 'loading' })
    t.mock.timers.tick(1)

    assert.equal(latest()?.status, 'failed')
    assert.equal(ports[0]?.terminated, true)
  })

  it('retries after a load timeout with a fresh worker', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { bridge, ports, latest } = setup({ loadTimeoutMs: 1000 })
    bridge.load()
    t.mock.timers.tick(1000)

    bridge.load()

    assert.equal(ports.length, 2)
    assert.deepEqual(latest(), { status: 'loading' })
  })

  it('does not time out a load that finished in time', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { bridge, ports, latest } = setup({ loadTimeoutMs: 1000 })
    bridge.load()
    ports[0]?.reply({ kind: 'loaded', id: loadIdOf(ports[0]) })

    t.mock.timers.tick(5000)

    assert.deepEqual(latest(), { status: 'ready' })
    assert.equal(ports[0]?.terminated, false)
  })

  it('keeps the crash message when the load timeout would have fired later', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { bridge, ports, latest } = setup({ loadTimeoutMs: 1000 })
    bridge.load()
    ports[0]?.crash('script error')

    t.mock.timers.tick(1000)

    assert.deepEqual(latest(), { status: 'failed', message: 'script error' })
  })

  it('ignores a crash from a worker that was already discarded', () => {
    const { bridge, ports, latest } = setup()
    bridge.load()
    ports[0]?.crash('first')
    bridge.load()

    ports[0]?.crash('late')

    assert.deepEqual(latest(), { status: 'loading' })
    assert.equal(ports[1]?.terminated, false)
  })

  it('ignores a load reply from a discarded worker, even one quoting the live request id', () => {
    const { bridge, ports, latest } = setup()
    bridge.load()
    ports[0]?.crash('script error')
    bridge.load()

    ports[0]?.reply({ kind: 'loaded', id: loadIdOf(ports[1]) })

    assert.deepEqual(latest(), { status: 'loading' })
  })
})

describe('SympyBridge run', () => {
  it('refuses to run before SymPy is ready, sending nothing', async () => {
    const { bridge, ports } = setup()
    bridge.load()

    await assert.rejects(bridge.run('1 + 1'), /not ready/)
    assert.equal(ports[0]?.sent.length, 1)
  })

  it('resolves with the value the worker returns for the code', async () => {
    const { bridge, ports } = setup()
    bridge.load()
    ports[0]?.reply({ kind: 'loaded', id: loadIdOf(ports[0]) })

    const result = bridge.run('2 + 2')
    const port = ports[0] as FakePort
    const request = port.sent[1]
    assert.deepEqual(request, { kind: 'run', id: runIdOf(port, 1), code: '2 + 2' })
    port.reply({ kind: 'result', id: runIdOf(port, 1), value: '4' })

    assert.equal(await result, '4')
  })

  it('rejects with the worker error message when the code fails', async () => {
    const { bridge, ports } = setup()
    bridge.load()
    ports[0]?.reply({ kind: 'loaded', id: loadIdOf(ports[0]) })

    const result = bridge.run('1/0')
    const port = ports[0] as FakePort
    port.reply({ kind: 'error', id: runIdOf(port, 1), message: 'ZeroDivisionError' })

    await assert.rejects(result, /ZeroDivisionError/)
  })

  it('times out, restarts the worker and rejects the other runs in flight', async () => {
    const { bridge, ports, latest } = setup()
    bridge.load()
    ports[0]?.reply({ kind: 'loaded', id: loadIdOf(ports[0]) })

    const first = bridge.run('slow()')
    const second = bridge.run('also slow()')
    const [firstOutcome, secondOutcome] = await Promise.allSettled([first, second])

    assert.equal(firstOutcome.status, 'rejected')
    assert.match(String(firstOutcome.reason), /timed out/)
    assert.equal(secondOutcome.status, 'rejected')
    assert.match(String(secondOutcome.reason), /restarted/)
    assert.equal(ports[0]?.terminated, true)
    assert.equal(ports.length, 2)
    assert.deepEqual(latest(), { status: 'loading' })
  })

  it('ignores replies from a worker that was restarted', async () => {
    const { bridge, ports, latest } = setup()
    bridge.load()
    ports[0]?.reply({ kind: 'loaded', id: loadIdOf(ports[0]) })
    await assert.rejects(bridge.run('slow()'), /timed out/)
    const oldPort = ports[0] as FakePort

    oldPort.reply({ kind: 'loaded', id: loadIdOf(oldPort) })

    assert.deepEqual(latest(), { status: 'loading' })
  })

  it('ignores a run result from a worker that was restarted, even one quoting the live run id', async () => {
    const { bridge, ports } = setup()
    bridge.load()
    ports[0]?.reply({ kind: 'loaded', id: loadIdOf(ports[0]) })
    await assert.rejects(bridge.run('slow()'), /timed out/)
    const [oldPort, freshPort] = ports as [FakePort, FakePort]
    freshPort.reply({ kind: 'loaded', id: loadIdOf(freshPort) })
    const fresh = bridge.run('fresh()')

    oldPort.reply({ kind: 'result', id: runIdOf(freshPort, 1), value: 'stale' })

    assert.equal(await outcomeOf(fresh), PENDING)
    freshPort.reply({ kind: 'result', id: runIdOf(freshPort, 1), value: 'fresh' })
    assert.equal(await fresh, 'fresh')
  })

  it('rejects the run in flight when the worker crashes', async () => {
    const { bridge, port } = readyBridge({ timeoutMs: 1000 })
    const result = bridge.run('1 + 1')

    port.crash('script error')

    assert.match(String(await outcomeOf(result)), /script error/)
  })

  it('restarts the worker after a fatal error and rejects the run that hit it', async () => {
    const { bridge, port, ports, latest } = readyBridge({ timeoutMs: 1000 })
    const result = bridge.run('boom()')

    port.reply({ kind: 'fatal', id: runIdOf(port, 1), message: 'wasm abort' })

    assert.match(String(await outcomeOf(result)), /wasm abort/)
    assert.equal(port.terminated, true)
    assert.equal(ports.length, 2)
    assert.deepEqual(latest(), { status: 'loading' })
  })

  it('sends one run at a time, the next when the previous one replies', async () => {
    const { bridge, port } = readyBridge({ timeoutMs: 1000 })
    const first = bridge.run('a')
    const second = bridge.run('b')
    assert.equal(port.sent.length, 2)

    port.reply({ kind: 'result', id: runIdOf(port, 1), value: 'A' })

    assert.equal(await first, 'A')
    assert.deepEqual(port.sent.at(-1), { kind: 'run', id: runIdOf(port, 2), code: 'b' })
    port.reply({ kind: 'result', id: runIdOf(port, 2), value: 'B' })
    assert.equal(await second, 'B')
  })

  it('does not count time spent queued behind another run against the second run', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { bridge, ports } = readyBridge({ timeoutMs: 100 })
    const first = bridge.run('a')
    const second = bridge.run('b')
    second.catch(() => undefined)
    t.mock.timers.tick(90)
    ports[0]?.reply({ kind: 'result', id: runIdOf(ports[0], 1), value: 'A' })

    t.mock.timers.tick(90)

    assert.equal(ports.length, 1)
    assert.equal(ports[0]?.terminated, false)
    t.mock.timers.tick(10)
    assert.equal(ports.length, 2)
    await assert.rejects(second, /timed out/)
    assert.equal(await first, 'A')
  })

  it('does not restart the worker once a run has replied in time', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { bridge, port, ports } = readyBridge({ timeoutMs: 100 })
    const result = bridge.run('quick')
    port.reply({ kind: 'result', id: runIdOf(port, 1), value: 'done' })

    t.mock.timers.tick(500)

    assert.equal(ports.length, 1)
    assert.equal(port.terminated, false)
    assert.equal(await result, 'done')
  })
})
