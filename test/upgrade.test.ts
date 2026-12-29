import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseChangelog } from '../src/changelog.ts'
import { calculate } from '../src/engine.ts'

const VERSION = '0.238.0-sumeral.6'
// the build the upgrade entry (#90) shipped with; that entry stays as history
const UPGRADE_VERSION = '0.237.0-sumeral.1'
// the build that made both limits answer again (#91, #93); history too
const LIMITS_VERSION = '0.237.0-sumeral.3'
const PACKAGE = '@cortex-js/compute-engine'
const FORK =
  'https://github.com/tokensalat/compute-engine/releases/download/v0.238.0-sumeral.6/cortex-js-compute-engine-0.238.0-sumeral.6.tgz'

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('package.json, the lockfile and the installed package use the Compute Engine build with our fixes', () => {
  assert.equal(JSON.parse(read('package.json')).dependencies[PACKAGE], FORK)
  const lock = read('pnpm-lock.yaml')
  assert.ok(lock.includes(`'${PACKAGE}':\n        specifier: ${FORK}\n        version: ${FORK}\n`))
  const entry = lock.slice(lock.indexOf(`\n  '${PACKAGE}@${FORK}':\n`)).split('\n\n')[0]
  assert.ok(entry.includes(`tarball: ${FORK}}`) && entry.includes(`version: ${VERSION}\n`), entry)
  assert.equal(JSON.parse(read(`node_modules/${PACKAGE}/package.json`)).version, VERSION)
})

test('Node 26 is pinned in .nvmrc, the package engines and every workflow', () => {
  assert.equal(read('.nvmrc').trim(), '26')
  assert.equal(JSON.parse(read('package.json')).engines.node, '>=26')
  const workflows = readdirSync(new URL('../.github/workflows', import.meta.url))
  for (const name of workflows) {
    const source = read(`.github/workflows/${name}`)
    const setups = source.match(/uses:\s*actions\/setup-node@/g) ?? []
    const nvmrcReads = source.match(/node-version-file:\s*\.nvmrc/g) ?? []
    assert.equal(nvmrcReads.length, setups.length, name)
    assert.ok(!source.includes('node-version:'), name)
  }
})

test('the changelog says what the upgrade changes', () => {
  const entries = parseChangelog(read('CHANGELOG.md'))
  const upgrade = entries.find((entry) => entry.pr === 90)
  assert.ok(upgrade, 'no changelog entry (#90) for the Compute Engine upgrade')
  assert.match(upgrade.title, /compute engine/i)
  const text = upgrade.items.join('\n').replaceAll(' ', '')
  assert.ok(text.includes(UPGRADE_VERSION), UPGRADE_VERSION)
  for (const part of [
    'x*(pi/2-atan(x))',
    'integrate(1/sqrt(x^2-1)',
    '0^0',
    'sin(x)/cos(x)',
    'tan(x)',
    'x*exp(x)=1',
    'LambertW(1)',
    '(1+a/x)^x',
    'e^a',
    'sqrt(x+sqrt(x))-sqrt(x)',
    'atan(x)^x',
  ])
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

test('solve gives the single roots 1/8 for x^(-1/3)=2 and 1/32 for 1/x^(1/5)=2', () => {
  assert.equal(calculate('solve(x^(-1/3)=2,x)', {}).symbolic, 'x = 1/8')
  assert.equal(calculate('solve(1/x^(1/5)=2,x)', {}).symbolic, 'x = 1/32')
})

test('solve gives the four distinct roots 2^(1/4)*(+-1 +- i) of x^4=-8', () => {
  assert.equal(
    calculate('solve(x^4 = -8, x)', {}).symbolic,
    'x in {(-(sqrt(2)/2) + sqrt(2)/2 * i) * 2^(3/4), (-(sqrt(2)/2) + -(sqrt(2)/2) * i) * 2^(3/4), (sqrt(2)/2 + sqrt(2)/2 * i) * 2^(3/4), (sqrt(2)/2 + -(sqrt(2)/2) * i) * 2^(3/4)}',
  )
})

test('solve gives twelve distinct roots of x^12=-32', () => {
  const roots = calculate('solve(x^12 = -32, x)', {}).symbolic.slice(0, -1).split('x in {')[1]
  assert.equal(new Set(roots.split(', ')).size, 12, roots)
})

test('a rational coefficient beside an unknown function keeps its number form', () => {
  const shown = calculate('foo(x)+log10(x)/3', {})
  assert.equal(shown.symbolic, '1/3 * log(x, 10) + foo(x)')
  assert.ok(!shown.symbolicTex.includes('Rational'), shown.symbolicTex)
})

test('a complex coefficient beside an unknown function keeps its number form', () => {
  const shown = calculate('foo(x)+log10(x)*(2+3i)', {})
  assert.ok(shown.symbolic.includes('(2 + 3i)'), shown.symbolic)
  assert.ok(shown.symbolic.includes('log(x, 10)'), shown.symbolic)
  assert.ok(!shown.symbolic.includes('Complex'), shown.symbolic)
  assert.ok(!shown.symbolicTex.includes('Complex'), shown.symbolicTex)
})

test('a conditional root shows its condition, not the If head', () => {
  const shown = calculate('solve(sqrt(x)=a,x)', {})
  assert.equal(shown.symbolic, 'x = a^2 {0 <= a}')
  assert.ok(shown.symbolicTex.includes('\\left\\{0\\le a\\right\\}'), shown.symbolicTex)
  assert.ok(!shown.symbolicTex.includes('If'), shown.symbolicTex)
})

test('the roots of sin(x)=a keep arcsin(a) and drop the If head', () => {
  const shown = calculate('solve(sin(x)=a,x)', {})
  assert.ok(!shown.symbolic.includes('If('), shown.symbolic)
  assert.ok(!shown.symbolicTex.includes('\\mathrm{If}'), shown.symbolicTex)
  assert.ok(shown.symbolic.includes('arcsin(a)'), shown.symbolic)
})

test('a conditional root keeps base-10 logs in its TeX', () => {
  for (const input of ['solve(sqrt(x)=log10(a),x)', 'solve(sin(x)=log10(a),x)']) {
    const shown = calculate(input, {})
    assert.ok(shown.symbolicTex.includes('\\log_{10}'), shown.symbolicTex)
    assert.ok(!shown.symbolicTex.includes('\\log('), shown.symbolicTex)
  }
})

test('the changelog says that the two limits answer again, above the upgrade entry', () => {
  const source = read('CHANGELOG.md')
  assert.ok(!source.includes('(#TBD)'), 'a heading still says (#TBD)')
  const entries = parseChangelog(source)
  const upgrade = entries.findIndex((entry) => entry.pr === 90)
  assert.ok(upgrade >= 0, 'no changelog entry (#90)')
  const fix = entries.slice(0, upgrade).find((entry) => {
    const text = `${entry.title}\n${entry.items.join('\n')}`.replaceAll(' ', '')
    return [LIMITS_VERSION, 'x*(pi/2-atan(x))', 'atan(x)^x'].every((part) => text.includes(part))
  })
  assert.ok(fix, `no entry above (#90) names ${LIMITS_VERSION} and both limits`)
  assert.ok((fix.pr ?? 0) > 90, `the new entry needs a PR number above 90, got ${fix.pr}`)
})

test('the changelog says the #105 entry moves to the build that fixes the roots of x^4=-8', () => {
  const entries = parseChangelog(read('CHANGELOG.md'))
  const entry = entries.find((candidate) => candidate.pr === 105)
  assert.ok(entry, 'no changelog entry (#105)')
  const text = `${entry.title}\n${entry.items.join('\n')}`.replaceAll(' ', '')
  for (const part of [VERSION, 'solve(x^4=-8,x)', 'x^12=-32']) assert.ok(text.includes(part), part)
})
