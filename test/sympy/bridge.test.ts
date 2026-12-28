import { describe, it } from 'node:test'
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

function setup() {
  const ports: FakePort[] = []
  const statuses: SympyStatus[] = []
  const bridge = createSympyBridge({
    createPort: (handlers) => {
      const port = new FakePort(handlers)
      ports.push(port)
      return port
    },
    indexURL: INDEX_URL,
    timeoutMs: TIMEOUT_MS,
    onStatusChange: (status) => statuses.push(status),
  })
  return { bridge, ports, statuses, latest: () => statuses.at(-1) }
}

const loadIdOf = (port: FakePort): number => {
  const request = port.sent[0]
  if (request?.kind !== 'load') throw new Error('expected a load request first')
  return request.id
}

const runIdOf = (port: FakePort, index: number): number => {
  const request = port.sent[index]
  if (request?.kind !== 'run') throw new Error('expected a run request')
  return request.id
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
})
