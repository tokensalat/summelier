// Stages the Pyodide files the app serves itself into public/pyodide: the runtime from the
// pinned npm package, and the wheels (not in the npm package) from the CDN, checked against
// the sha256 values in pyodide-lock.json. Run before every build and dev start.
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  cdnFileUrl,
  isChecksumOf,
  packageClosure,
  staleFiles,
  withRetries,
  type LockedPackage,
  type PyodideLock,
} from './pyodide-assets.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const pyodideDir = join(root, 'node_modules', 'pyodide')
const outDir = join(root, 'public', 'pyodide')
const CORE_FILES = [
  'pyodide.asm.mjs',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json',
] as const
// the app's calculations need SymPy; its dependencies come along from the lock file
const PACKAGES = ['sympy'] as const
// a flaky CDN connection often succeeds on a second or third try
const DOWNLOAD_ATTEMPTS = 3

async function main(): Promise<void> {
  const lock = JSON.parse(
    await readFile(join(pyodideDir, 'pyodide-lock.json'), 'utf8'),
  ) as PyodideLock
  const { version } = JSON.parse(await readFile(join(pyodideDir, 'package.json'), 'utf8')) as {
    version: string
  }
  const wheels = packageClosure(lock, PACKAGES)
  await mkdir(outDir, { recursive: true })
  await Promise.all(CORE_FILES.map((file) => copyFile(join(pyodideDir, file), join(outDir, file))))
  for (const entry of wheels) await fetchWheel(version, entry)
  await removeStaleFiles([...CORE_FILES, ...wheels.map((entry) => entry.file_name)])
}

async function fetchWheel(version: string, entry: LockedPackage): Promise<void> {
  const file = join(outDir, entry.file_name)
  if (await hasChecksum(file, entry.sha256)) return
  const url = cdnFileUrl(version, entry.file_name)
  const bytes = await withRetries(DOWNLOAD_ATTEMPTS, () => download(url, entry.sha256)).catch(
    (error: unknown) => {
      throw new Error(`${url}: ${error instanceof Error ? error.message : String(error)}`)
    },
  )
  // write under a temporary name so an interrupted download never looks complete
  await writeFile(`${file}.part`, bytes)
  await rename(`${file}.part`, file)
}

async function download(url: string, sha256: string): Promise<Uint8Array> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!isChecksumOf(bytes, sha256)) throw new Error('sha256 differs from pyodide-lock.json')
  return bytes
}

async function removeStaleFiles(expected: readonly string[]): Promise<void> {
  const stale = staleFiles(await readdir(outDir), expected)
  await Promise.all(stale.map((file) => rm(join(outDir, file), { force: true })))
}

async function hasChecksum(file: string, sha256: string): Promise<boolean> {
  try {
    return isChecksumOf(await readFile(file), sha256)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
