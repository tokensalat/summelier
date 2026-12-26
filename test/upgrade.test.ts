import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseChangelog } from '../src/changelog.ts'
import { calculate } from '../src/engine.ts'

const VERSION = '0.237.0'
const PACKAGE = '@cortex-js/compute-engine'

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('package.json, the lockfile and the installed package are on the latest Compute Engine', () => {
  assert.equal(JSON.parse(read('package.json')).dependencies[PACKAGE], `^${VERSION}`)
  const locked = JSON.parse(read('package-lock.json')).packages
  assert.equal(locked[''].dependencies[PACKAGE], `^${VERSION}`)
  assert.equal(locked[`node_modules/${PACKAGE}`].version, VERSION)
  assert.equal(JSON.parse(read(`node_modules/${PACKAGE}/package.json`)).version, VERSION)
})

test('every workflow runs on Node 26, which Compute Engine needs', () => {
  const workflows = readdirSync(new URL('../.github/workflows', import.meta.url))
  for (const name of workflows) {
    const source = read(`.github/workflows/${name}`)
    const setups = source.match(/uses:\s*actions\/setup-node@/g) ?? []
    const versions = [...source.matchAll(/node-version:\s*(\S+)/g)].map((match) => match[1])
    assert.deepEqual(
      versions,
      setups.map(() => '26'),
      name,
    )
  }
})

test('the changelog says what the upgrade changes, with the results it now refuses', () => {
  const entries = parseChangelog(read('CHANGELOG.md'))
  const upgrade = entries.find((entry) => /compute engine/i.test(entry.title))
  assert.ok(upgrade, 'no changelog entry for the Compute Engine upgrade')
  const text = upgrade.items.join('\n').replaceAll(' ', '')
  for (const part of ['x^(-1/3)=2', '1/x^(1/5)=2', 'x*(pi/2-atan(x))', 'integrate(1/sqrt(x^2-1)'])
    assert.ok(text.includes(part), part)
  assert.ok(entries.some((entry) => entry.pr === 89))
})

test('a sine of a sine is computed', () => {
  const numeric = Number(calculate('sin(sin(10))', {}).numeric)
  assert.ok(Math.abs(numeric - Math.sin(Math.sin(10))) < 1e-9, String(numeric))
})

test('0/0 shows NaN', () => {
  const shown = calculate('0/0', {})
  assert.equal(shown.symbolic, 'NaN')
  assert.equal(shown.symbolicTex, '\\operatorname{NaN}')
})
