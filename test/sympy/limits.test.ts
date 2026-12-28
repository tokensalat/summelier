import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { sympyTreeOf } from '../../src/sympy/tree.ts'
import { runBounded, stop } from './bounded.ts'
import { close, codeFor, type Computed } from './compute.ts'

after(stop)

async function timed(input: string, limit?: number) {
  const { value, ms } = await runBounded(codeFor(input), limit)
  return { result: JSON.parse(value) as Computed, ms }
}

test('a power of more than 100000 digits is declined within 1 s', async () => {
  for (const input of ['9^9^9', 'x-9^9^9', '9^(x+9^9)', '2^(10^10*x)', 'exp(x+9^9*ln(9))']) {
    if (!sympyTreeOf(input, {})) continue
    const { result, ms } = await timed(input, 10_000)
    assert.equal(result.declined, true, input)
    assert.ok(ms < 1000, `${input} took ${ms} ms`)
  }
})

test('no simplification starts a big-integer step that cannot be stopped', async () => {
  const { result } = await timed('x+10^9*ln(3)+10^9*ln(7)', 8000)
  assert.equal(result.declined, false)
})

test('cosh(64)-7/18 stays under 2 s on repeated runs', async () => {
  for (let run = 0; run < 3; run++) {
    const { ms } = await timed('cosh(64)-7/18', 10_000)
    assert.ok(ms < 2000, `run ${run} took ${ms} ms`)
  }
})

/** Python run after the program's own definitions; it must leave its answer in `out`. */
async function withBudget(python: string): Promise<unknown> {
  const code = `${codeFor('1')}
def loop():
    while True:
        pass
${python}
json.dumps(out)
`
  return JSON.parse((await runBounded(code, 10_000)).value)
}

test('a Deadline swallowed once still ends the run', async () => {
  const out = await withBudget(`
def swallow():
    try:
        loop()
    except Deadline:
        pass
    loop()
try:
    budget(time.monotonic() + 0.2, swallow)
    out = 'returned'
except Deadline:
    out = 'deadline'
`)
  assert.equal(out, 'deadline')
})

test('after a run, monitoring is off and the precision is restored', async () => {
  const out = await withBudget(`
def raise_precision():
    mp.prec = 1000
    loop()
before = mp.prec
try:
    budget(time.monotonic() + 0.2, raise_precision)
except Deadline:
    pass
out = [sys.monitoring.get_tool(4) is not None, sys.monitoring.get_events(4), mp.prec == before]
`)
  assert.deepEqual(out, [true, 0, true])
})

test('a nested budget never extends the outer one', async () => {
  const out = await withBudget(`
started = time.monotonic()
try:
    budget(started + 0.2, lambda: budget(started + 60, loop))
except Deadline:
    pass
out = time.monotonic() - started
`)
  assert.ok((out as number) < 2, String(out))
})

test('a shorter nested budget leaves the outer one running', async () => {
  const out = await withBudget(`
def outer():
    try:
        budget(time.monotonic() + 0.1, loop)
    except Deadline:
        pass
    return 'alive'
out = budget(time.monotonic() + 5, outer)
`)
  assert.equal(out, 'alive')
})

test('factors next to a logarithm do not multiply into an unstoppable integer power', async () => {
  const product = 5000 * Math.log(2) * (5000 * Math.log(3) + 1)
  const cases: [string, number?][] = [
    ['5000*ln(2)*(5000*ln(3)+1)', product],
    ['9000*ln(2)*(9000*ln(3)+9000)', 9000 * Math.log(2) * (9000 * Math.log(3) + 9000)],
    ['(5000*sqrt(2)+1)*(5000*sqrt(2)*ln(3))+x'],
    // closed powers and powers SymPy only forms while it simplifies
    ['(sqrt(2)+1)^20*sqrt(2)*ln(3)+x'],
    ['(9*sin(x)^2+9*cos(x)^2)^8*ln(3)'],
  ]
  for (const [input, want] of cases) {
    const { result, ms } = await timed(input, 10_000)
    assert.equal(result.declined, false, input)
    if (want === undefined) assert.notEqual(result.symbolic, '', input)
    else close(result.numeric, want)
    assert.ok(ms < 2000, `${input} took ${ms} ms`)
  }
})
