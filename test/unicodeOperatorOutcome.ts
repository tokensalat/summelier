/** What a call gives: its value, or the message, hint and position of what it throws. */
export function outcome(run: () => unknown): unknown {
  try {
    return { value: run() }
  } catch (error) {
    const { message, hint, pos } = error as Error & { hint?: string; pos?: number }
    return { message, hint, pos }
  }
}

/** `outcome` of a call that may return a promise. */
export async function settled(run: () => unknown): Promise<unknown> {
  try {
    return { value: await run() }
  } catch (error) {
    return outcome(() => {
      throw error
    })
  }
}
