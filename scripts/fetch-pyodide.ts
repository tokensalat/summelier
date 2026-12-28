// Stages the Pyodide files the app serves itself into public/pyodide: the runtime from the
// pinned npm package, and the wheels (not in the npm package) from the CDN, checked against
// the sha256 values in pyodide-lock.json. Run before every build and dev start.
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  cdnFileUrl,
  isChecksumOf,
  packageClosure,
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

async function main(): Promise<void> {
  const lock = JSON.parse(
    await readFile(join(pyodideDir, 'pyodide-lock.json'), 'utf8'),
  ) as PyodideLock
  const { version } = JSON.parse(await readFile(join(pyodideDir, 'package.json'), 'utf8')) as {
    version: string
  }
  await mkdir(outDir, { recursive: true })
  await Promise.all(CORE_FILES.map((file) => copyFile(join(pyodideDir, file), join(outDir, file))))
  for (const entry of packageClosure(lock, PACKAGES)) await fetchWheel(version, entry)
}

async function fetchWheel(version: string, entry: LockedPackage): Promise<void> {
  const file = join(outDir, entry.file_name)
  if (await hasChecksum(file, entry.sha256)) return
  const response = await fetch(cdnFileUrl(version, entry.file_name))
  if (!response.ok) throw new Error(`${entry.file_name}: HTTP ${response.status}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!isChecksumOf(bytes, entry.sha256)) {
    throw new Error(`${entry.file_name}: sha256 differs from pyodide-lock.json`)
  }
  // write under a temporary name so an interrupted download never looks complete
  await writeFile(`${file}.part`, bytes)
  await rename(`${file}.part`, file)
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
