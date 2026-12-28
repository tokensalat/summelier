import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useCalcStore } from '../../src/stores/calc.ts'
import { useSettingsStore } from '../../src/stores/settings.ts'

const KEY = 'summelier:state:v2'
const FORMER_KEY = 'summelier:state'
let saved: Map<string, string>

beforeEach(() => {
  saved = new Map()
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => saved.set(k, v),
    },
  })
  setActivePinia(createPinia())
})

test('statements run in order and definitions carry over', async () => {
  const store = useCalcStore()
  await store.evaluate('x = 2+4; y = x*2\nx+y')
  assert.deepEqual(
    store.history.map((e) => e.symbolic),
    ['6', '12', '18'],
  )
  assert.equal(store.vars.x, '2 + 4')
})

test('a failing statement is reported and the rest still run', async () => {
  const store = useCalcStore()
  await store.evaluate('1+; 2+3')
  assert.equal(store.history.length, 2)
  assert.ok(store.history[0].error)
  assert.equal(store.history[1].symbolic, '5')
})

test('errors keep their hint and position', async () => {
  const store = useCalcStore()
  await store.evaluate('a=3, b=4')
  assert.match(store.history[0].hint ?? '', /a=3; b=4/)
  await store.evaluate('(x+4')
  assert.equal(store.history[1].where?.col, 4)
  assert.equal(store.history[1].where?.before, '(x+4')
})

test('remove forgets a variable', async () => {
  const store = useCalcStore()
  await store.evaluate('x = 1')
  store.remove('x')
  assert.deepEqual(store.vars, {})
})

test('single solutions are stored only when the setting is on', async () => {
  const store = useCalcStore()
  await store.evaluate('x+2 = 4')
  assert.deepEqual(store.vars, {})

  useSettingsStore().storeSolutions = true
  await store.evaluate('x+2 = 4')
  assert.equal(store.vars.x, '2')
})

test('history and variables survive a reload', async () => {
  await useCalcStore().evaluate('x = 2+4; x*2')
  await nextTick()

  setActivePinia(createPinia()) // a fresh "page load"
  const store = useCalcStore()
  assert.deepEqual(
    store.history.map((e) => e.symbolic),
    ['6', '12'],
  )
  assert.equal(store.vars.x, '2 + 4')
})

test('clear empties the history but keeps variables, and that is saved too', async () => {
  const store = useCalcStore()
  await store.evaluate('x = 1')
  store.clear()
  await nextTick()
  assert.deepEqual(store.history, [])
  assert.deepEqual(JSON.parse(saved.get(KEY) ?? '{}'), {
    version: 2,
    history: [],
    vars: { x: '1' },
  })
})

test('only the most recent 200 entries are saved', async () => {
  const store = useCalcStore()
  await store.evaluate(Array.from({ length: 205 }, (_, i) => String(i)).join(';'))
  await nextTick()
  const { history } = JSON.parse(saved.get(KEY) ?? '{}')
  assert.equal(history.length, 200)
  assert.equal(history.at(-1).input, '204')
})

test('an unreadable save starts fresh', () => {
  saved.set(KEY, '{not json')
  const store = useCalcStore()
  assert.deepEqual(store.history, [])
  assert.deepEqual(store.vars, {})
})

test('a failing save does not break the app', async () => {
  Object.assign(globalThis, {
    localStorage: {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
    },
  })
  const store = useCalcStore()
  await store.evaluate('1+1')
  await nextTick()
  assert.equal(store.history[0].symbolic, '2')
})

test('a save under the former app name is still loaded, and written under the new one', async () => {
  saved.set('sumeral:state', JSON.stringify({ history: [], vars: { x: '5' } }))
  const store = useCalcStore()
  assert.deepEqual(store.vars, { x: '5' })
  await store.evaluate('y = x + 1')
  await nextTick()
  assert.deepEqual(JSON.parse(saved.get(KEY) ?? '{}').vars, { x: '5', y: '5 + 1' })
})

test('functions persist across reload and survive clear', async () => {
  const store = useCalcStore()
  await store.evaluate('f(x) = x^2')
  store.clear()
  await nextTick()
  setActivePinia(createPinia()) // a fresh "page load"
  const again = useCalcStore()
  await again.evaluate('f(3)')
  assert.equal(again.history.at(-1)?.numeric, '9')
})

test('clearVars forgets variables and functions but keeps the history', async () => {
  const store = useCalcStore()
  await store.evaluate('x = 1; f(y) = y')
  store.clearVars()
  assert.deepEqual(store.vars, {})
  assert.equal(store.history.length, 2)
})

test('scope gives calculations and plots the last result as ans, and stores nothing', async () => {
  const store = useCalcStore()
  await store.evaluate('2+3')
  assert.equal(store.scope().ans, '5')
  assert.equal(store.vars.ans, undefined)
})

test('a command result keeps the curves it can plot', async () => {
  const [entry] = await useCalcStore().evaluate('diff(x^2)')
  assert.deepEqual(entry.plot, ['x ^ 2', '2 * x'])
})

test('a plot curve the graph cannot draw is left out, and so is its button', async () => {
  const [entry] = await useCalcStore().evaluate('limit(sqrt(-x^2-1), 0)')
  assert.equal(entry.plot, undefined)
})

test('a definite integral keeps the area it shades with its plot', async () => {
  const [entry] = await useCalcStore().evaluate('integrate(x^2, x, 0, 1)')
  assert.deepEqual(entry.plot, ['x ^ 2'])
  assert.deepEqual(entry.area, { from: '0', to: '1' })
})

test('a solve keeps its real roots with its plot', async () => {
  const [entry] = await useCalcStore().evaluate('solve(x^2 = 4, x)')
  assert.deepEqual(
    [...(entry.roots ?? [])].sort((a, b) => a - b),
    [-2, 2],
  )
})

test('a solve with a real root keeps no roots when none of its curves can be drawn', async () => {
  const [entry] = await useCalcStore().evaluate('solve(sqrt(-1)*x + x = 2 + sqrt(-1)*x, x)')
  assert.equal(entry.plot, undefined)
  assert.equal(entry.roots, undefined)
})

test('a command result plots a curve once when its derivative is the same curve', async () => {
  const [entry] = await useCalcStore().evaluate('diff(exp(x))')
  assert.deepEqual(entry.plot, ['exp(x)'])
})

test('a save from before @ is marked on load and written again at the current version', async () => {
  saved.set(FORMER_KEY, JSON.stringify({ history: [], vars: { y: '3 * m' } }))
  const store = useCalcStore()
  assert.equal(store.vars.y, '3 * @m')
  await nextTick()
  const written = JSON.parse(saved.get(KEY) ?? '{}')
  assert.equal(written.version, 2)
  assert.equal(written.vars.y, '3 * @m')
})

test('a save at the current version is loaded as it was written', () => {
  saved.set(KEY, JSON.stringify({ version: 2, history: [], vars: { y: '3 * m' } }))
  assert.equal(useCalcStore().vars.y, '3 * m')
})

test('a save from before @ is kept under its own key, which the new save does not overwrite', async () => {
  const former = JSON.stringify({ history: [], vars: { y: '3 * m' } })
  saved.set(FORMER_KEY, former)
  const store = useCalcStore()
  await store.evaluate('z = 1')
  await nextTick()
  assert.equal(saved.get(FORMER_KEY), former)
  assert.equal(JSON.parse(saved.get(KEY) ?? '{}').vars.y, '3 * @m')
})

test('a save under the new key is loaded in preference to an older one', () => {
  saved.set(FORMER_KEY, JSON.stringify({ history: [], vars: { x: '5' } }))
  saved.set(KEY, JSON.stringify({ version: 2, history: [], vars: { x: '1' } }))
  assert.deepEqual(useCalcStore().vars, { x: '1' })
})

test('a save at a later version than this app knows is loaded as it was written', () => {
  saved.set(KEY, JSON.stringify({ version: 3, history: [], vars: { y: '3 m' } }))
  assert.equal(useCalcStore().vars.y, '3 m')
})

test('the calculator reads trigonometric names in the angle setting', async () => {
  const calc = useCalcStore()
  useSettingsStore().angle = 'deg'
  await calc.evaluate('sin(30)')
  assert.equal(calc.history.at(-1)?.numeric, '0.5')
})

test('a definition typed in degrees keeps its degrees after the setting changes', async () => {
  const calc = useCalcStore()
  const settings = useSettingsStore()
  settings.angle = 'deg'
  await calc.evaluate('a = sin(30)')
  settings.angle = 'rad'
  await calc.evaluate('a')
  assert.equal(calc.history.at(-1)?.numeric, '0.5')
})
