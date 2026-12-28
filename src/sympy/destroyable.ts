// Only a Python object or callable converted to JS, a PyProxy, holds memory that has to be released
export interface Destroyable {
  destroy(): void
}

export function isDestroyable(value: unknown): value is Destroyable {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'destroy' in value &&
    typeof value.destroy === 'function'
  )
}
