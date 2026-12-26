import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { sep } from 'node:path'
import { fileURLToPath } from 'node:url'

// every property file reads its seed and run count from the helper, so the nightly env overrides reach it
const TEST_DIRECTORY = fileURLToPath(new URL('.', import.meta.url))
const HELPER_IMPORT = /from '(\.\.?\/)+propertyOptions\.ts'/

function propertyTestFiles(): string[] {
  return readdirSync(TEST_DIRECTORY, { recursive: true })
    .map(String)
    .filter((path) => path.endsWith('Properties.test.ts'))
    .map((path) => path.split(sep).join('/'))
}

function usesFastCheckWithoutHelper(path: string): boolean {
  const source = readFileSync(TEST_DIRECTORY + path, 'utf8')
  return source.includes('fc.assert(') && !HELPER_IMPORT.test(source)
}

test('every property test file with fc.assert reads its seed and runs from the helper', () => {
  const offenders = propertyTestFiles().filter(usesFastCheckWithoutHelper)
  assert.deepEqual(offenders, [])
})

test('the coverage check finds property test files in subdirectories', () => {
  assert.ok(propertyTestFiles().some((path) => path.includes('/')))
})

test('the coverage check finds at least one property test file', () => {
  assert.ok(propertyTestFiles().length > 0)
})
