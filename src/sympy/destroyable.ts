// Only a Python object or callable converted to JS, a PyProxy, holds memory that has to be released
export function isDestroyable(value: unknown): value is { destroy(): void } {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'destroy' in value &&
    typeof value.destroy === 'function'
  )
}
