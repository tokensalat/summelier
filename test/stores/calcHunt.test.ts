import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useCalcStore } from '../../src/stores/calc.ts'

const KEY = 'summelier:state:v2'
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

const lastNumeric = async (store: ReturnType<typeof useCalcStore>, input: string) =>
  (await store.evaluate(input)).at(-1)?.numeric

test(
  'ans from before a reload is still ans when 200 later entries pushed it out of the save',
  {
    todo: 'the save keeps only the last 200 entries, so a reload loses the last result that has ans',
  },
  async () => {
    const store = useCalcStore()
    await store.evaluate('7')
    await store.evaluate(Array.from({ length: 200 }, (_, i) => `f${i}(x) = x`).join(';'))
    await nextTick()
    setActivePinia(createPinia()) // a fresh page load
    assert.equal(await lastNumeric(useCalcStore(), 'ans'), '7')
  },
)

test(
  'a variable named hasOwnProperty reads as its value',
  {
    todo: 'the store keeps variables in a reactive proxy, which reads hasOwnProperty as the built-in method',
  },
  async () => {
    const store = useCalcStore()
    await store.evaluate('hasOwnProperty = 2')
    assert.equal(await lastNumeric(store, 'hasOwnProperty + 1'), '3')
  },
)

test(
  'a variable named __proto__ is stored and reads as its value',
  {
    todo: 'assigning __proto__ on the variables object sets the prototype, so the value is dropped silently',
  },
  async () => {
    const store = useCalcStore()
    await store.evaluate('__proto__ = 3')
    assert.equal(await lastNumeric(store, '__proto__ + 1'), '4')
  },
)

test(
  'a saved variable named ans does not stand in for a missing result',
  {
    todo: 'restore keeps a saved variable named ans, so ans reads it with no result to use',
  },
  async () => {
    saved.set(KEY, JSON.stringify({ version: 2, history: [], vars: { ans: '5' } }))
    const store = useCalcStore()
    assert.match((await store.evaluate('ans')).at(-1)?.error ?? '', /No previous result/)
  },
)
