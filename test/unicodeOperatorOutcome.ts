/** What a call gives: its value, or the message, hint and position of what it throws. */
export function outcome(run: () => unknown): unknown {
  try {
    return { value: run() }
  } catch (error) {
    const { message, hint, pos } = error as Error & { hint?: string; pos?: number }
    return { message, hint, pos }
  }
}
