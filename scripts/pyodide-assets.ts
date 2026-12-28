import { createHash } from 'node:crypto'

export interface LockedPackage {
  readonly file_name: string
  readonly sha256: string
  readonly depends: readonly string[]
  readonly version: string
}

export interface PyodideLock {
  readonly packages: Readonly<Record<string, LockedPackage>>
}

/** The packages to fetch for the requested ones: each once, with everything they depend on. */
export function packageClosure(lock: PyodideLock, names: readonly string[]): LockedPackage[] {
  const seen = new Map<string, LockedPackage>()
  const visit = (name: string): void => {
    if (seen.has(name)) return
    const entry = lock.packages[name]
    if (!entry) throw new Error(`Pyodide lock file has no package "${name}"`)
    seen.set(name, entry)
    entry.depends.forEach(visit)
  }
  names.forEach(visit)
  return [...seen.values()]
}

export function isChecksumOf(bytes: Uint8Array, expectedSha256: string): boolean {
  return createHash('sha256').update(bytes).digest('hex') === expectedSha256
}

/** Pyodide publishes each release's files under this jsDelivr path. */
export function cdnFileUrl(version: string, fileName: string): string {
  return `https://cdn.jsdelivr.net/pyodide/v${version}/full/${fileName}`
}

/** Files in the staged folder that the expected set does not name, such as old wheels or partial downloads. */
export function staleFiles(present: readonly string[], expected: readonly string[]): string[] {
  const wanted = new Set(expected)
  return present.filter((file) => !wanted.has(file))
}

/** Runs the action until it succeeds, rethrowing the last error once the attempts run out. */
export async function withRetries<T>(attempts: number, action: () => Promise<T>): Promise<T> {
  let lastError: unknown
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await action()
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}
