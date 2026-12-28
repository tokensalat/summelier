import { isFatalPyodideError } from './fatal.ts'
import type { SympyReply, SympyRequest } from './protocol.ts'

function failureReply(request: SympyRequest, error: unknown): SympyReply {
  const message = error instanceof Error ? error.message : String(error)
  return isFatalPyodideError(error)
    ? { kind: 'fatal', id: request.id, message }
    : { kind: 'error', id: request.id, message }
}

// Every rejection ends at `report`, the same path a crashed worker takes, so none is dropped.
export function serveRequest(
  request: SympyRequest,
  answer: (request: SympyRequest) => Promise<SympyReply>,
  deliver: (reply: SympyReply) => void,
  report: (error: unknown) => void,
): Promise<void> {
  return answer(request)
    .catch((error: unknown) => failureReply(request, error))
    .then(deliver)
    .catch(report)
}
