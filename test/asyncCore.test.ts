import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextTick } from 'vue'
import fc from 'fast-check'
import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia'
import { calculate } from '../src/engine.ts'
import { preview } from '../src/preview.ts'
import { useCalcStore } from '../src/stores/calc.ts'
import { useGraphStore } from '../src/stores/graph.ts'
import { propertyRuns, propertySeed } from './propertyOptions.ts'
import { ANGLES, INPUTS, capture } from './asyncCapture.ts'
import expected from './fixtures/asyncOutcomes.json' with { type: 'json' }

const saved = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => saved.set(k, v),
  },
})

let pinia: Pinia | undefined
/** A page with empty storage. */
function freshPage() {
  if (pinia) disposePinia(pinia)
  saved.clear()
  pinia = createPinia()
  setActivePinia(pinia)
  return { calc: useCalcStore(), graph: useGraphStore() }
}

/** `call`'s result, after checking that it is a promise. */
function promised<T>(call: T): Promise<Awaited<T>> {
  assert.ok(call instanceof Promise, 'expected a Promise')
  return call as Promise<Awaited<T>>
}

test('calculate and preview return promises, and an invalid input rejects', async () => {
  assert.equal((await promised(calculate('2+3', {}))).numeric, '5')
  assert.ok((await promised(preview('2+3', {})))?.inputTex)
  assert.equal(await promised(preview('', {})), null)
  for (const input of ['', '2+', 'ans = 5'])
    await assert.rejects(promised(calculate(input, {})), Error, input)
})

test('calculate and preview give what the synchronous ones gave', async () => {
  const outcomes: Record<string, unknown> = expected
  promised(calculate('1', {}))
  promised(preview('1', {}))
  for (const angle of ANGLES)
    for (const input of INPUTS)
      assert.deepEqual(
        await capture(input, angle),
        outcomes[`${angle} ${input}`],
        `${angle} ${input}`,
      )
})

test('evaluate resolves to its entries once they are in the history', async () => {
  const { calc } = freshPage()
  const entries = await promised(calc.evaluate('x = 2+3; 2+; x*2'))
  assert.deepEqual(
    entries.map((e) => [e.input, e.numeric, !!e.error]),
    [
      ['x = 2+3', '5', false],
      ['2+', '', true],
      ['x*2', '10', false],
    ],
  )
  assert.equal(calc.history.length, 3)
  assert.equal(calc.ans, '10')
})

test('evaluations that are not awaited run in submit order', async () => {
  const { calc } = freshPage()
  const first = promised(calc.evaluate('x=2+3; y=x+1'))
  const second = promised(calc.evaluate('x*y'))
  assert.deepEqual(
    (await second).map((e) => e.numeric),
    ['30'],
  )
  await first
  assert.deepEqual(
    calc.history.map((e) => e.input),
    ['x=2+3', 'y=x+1', 'x*y'],
  )
})

test('graph submit records the input at once and resolves when its curves are there', async () => {
  const { graph } = freshPage()
  const done = promised(graph.submit('f(x) = x^2; 2x'))
  assert.deepEqual(graph.history, ['f(x) = x^2; 2x'])
  await done
  assert.equal(graph.error, '')
  assert.equal(graph.curves.length, 2)
})

// `f(x, 1)` cannot be drawn while f takes one argument, so a redefinition that overtakes it adds a curve
for (const later of ['calc', 'graph'] as const)
  test(`a ${later} submit made before a graph submit resolves runs after all of it`, async () => {
    const run = async (awaiting: boolean) => {
      const { calc, graph } = freshPage()
      const first = promised(graph.submit('f(x) = x; f(x, 1)'))
      if (awaiting) await first
      const second = promised(
        later === 'calc' ? calc.evaluate('f(x, y) = x+y') : graph.submit('f(x, y) = x+y'),
      )
      await Promise.all([first, second])
      return {
        inputs: calc.history.map((e) => e.input),
        vars: { ...calc.vars },
        curves: graph.curves.map((c) => c.src),
        error: graph.error,
      }
    }
    const inOrder = await run(true)
    assert.ok(!inOrder.curves.includes('f(x, 1)'), 'f(x, 1) was drawn')
    assert.deepEqual(await run(false), inOrder)
  })

const statement = fc.constantFrom(
  'a = 2',
  'a = a+1',
  'b = a*3',
  'ans*2',
  'b+ans',
  'f(x) = a*x',
  'f(x) = x^2',
  'f(2)',
  'a*x',
  'x+b',
  'sin(x)',
  '2+',
  'x+y = 1',
  'x^2 = 4',
  '1/0',
)
const submission = fc.record({
  graph: fc.boolean(),
  input: fc.array(statement, { minLength: 1, maxLength: 3 }).map((s) => s.join('; ')),
})

test('submissions that are not awaited give what awaiting each one gives', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(submission, { minLength: 1, maxLength: 5 }), async (submissions) => {
      const run = async (awaiting: boolean) => {
        const { calc, graph } = freshPage()
        const pending: unknown[] = []
        for (const s of submissions) {
          const done = promised(s.graph ? graph.submit(s.input) : calc.evaluate(s.input))
          if (awaiting) await done
          pending.push(done)
        }
        await Promise.all(pending)
        await nextTick()
        return JSON.parse(
          JSON.stringify({
            history: calc.history,
            vars: calc.vars,
            ans: calc.ans,
            curves: graph.curves,
            error: graph.error,
            graphHistory: graph.history,
            saved: [...saved].sort(),
          }),
        )
      }
      assert.deepEqual(await run(false), await run(true))
    }),
    { seed: propertySeed(6521), numRuns: propertyRuns(60, process.env, 20) },
  )
})
