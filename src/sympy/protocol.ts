// Messages between the page and the SymPy worker. Every request carries an id, and the reply
// repeats it, so the page can match a reply to the call that asked for it.
export type SympyRequest =
  | { readonly kind: 'load'; readonly id: number; readonly indexURL: string }
  | { readonly kind: 'run'; readonly id: number; readonly code: string }

export type SympyReply =
  | { readonly kind: 'loaded'; readonly id: number }
  | { readonly kind: 'result'; readonly id: number; readonly value: string }
  | { readonly kind: 'error'; readonly id: number; readonly message: string }
  // the Python runtime is unusable after this, so the page must replace the worker
  | { readonly kind: 'fatal'; readonly id: number; readonly message: string }
