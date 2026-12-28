import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { serveRequest } from '../../src/sympy/workerMessage.ts'
import type { SympyReply, SympyRequest } from '../../src/sympy/protocol.ts'

const runRequest: SympyRequest = { kind: 'run', id: 7, code: '1 + 1' }

function recorder() {
  const replies: SympyReply[] = []
  const reports: unknown[] = []
  return {
    replies,
    reports,
    deliver: (reply: SympyReply) => {
      replies.push(reply)
    },
    report: (error: unknown) => {
      reports.push(error)
    },
  }
}

describe('serveRequest', () => {
  it('delivers the reply the answer produces', async () => {
    const { replies, reports, deliver, report } = recorder()
    const answer = async (): Promise<SympyReply> => ({ kind: 'result', id: 7, value: '2' })

    await serveRequest(runRequest, answer, deliver, report)

    assert.deepEqual(replies, [{ kind: 'result', id: 7, value: '2' }])
    assert.deepEqual(reports, [])
  })

  it('delivers an error reply when the answer rejects with an ordinary error', async () => {
    const { replies, deliver, report } = recorder()
    const answer = async (): Promise<SympyReply> => {
      throw new Error('ZeroDivisionError')
    }

    await serveRequest(runRequest, answer, deliver, report)

    assert.deepEqual(replies, [{ kind: 'error', id: 7, message: 'ZeroDivisionError' }])
  })

  it('delivers a fatal reply when the answer rejects with a fatal Pyodide error', async () => {
    const { replies, deliver, report } = recorder()
    const answer = async (): Promise<SympyReply> => {
      throw Object.assign(new Error('abort'), { pyodide_fatal_error: true })
    }

    await serveRequest(runRequest, answer, deliver, report)

    assert.deepEqual(replies, [{ kind: 'fatal', id: 7, message: 'abort' }])
  })

  it('reports to the page when delivering the reply fails', async () => {
    const { reports, report } = recorder()
    const postFailure = new Error('DataCloneError')
    const answer = async (): Promise<SympyReply> => ({ kind: 'result', id: 7, value: '2' })
    const deliver = () => {
      throw postFailure
    }

    await serveRequest(runRequest, answer, deliver, report)

    assert.deepEqual(reports, [postFailure])
  })

  it('reports to the page when a malformed request cannot even be answered', async () => {
    const { reports, deliver, report } = recorder()
    // a message the page never sends; the type rules it out, so the test forces it through
    const malformed = null as unknown as SympyRequest
    const answer = async (): Promise<SympyReply> => {
      throw new Error('boom')
    }

    await serveRequest(malformed, answer, deliver, report)

    assert.equal(reports.length, 1)
  })
})
