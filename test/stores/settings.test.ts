import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { useSettingsStore } from '../../src/stores/settings.ts'

const KEY = 'summelier:settings'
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

test('storeSolutions is off by default', () => {
  assert.equal(useSettingsStore().storeSolutions, false)
})

test('changes are saved and restored', async () => {
  useSettingsStore().storeSolutions = true
  await nextTick()
  assert.deepEqual(JSON.parse(saved.get(KEY) ?? '{}'), { storeSolutions: true })

  setActivePinia(createPinia()) // a fresh "page load"
  assert.equal(useSettingsStore().storeSolutions, true)
})

test('a corrupt saved value falls back to defaults', () => {
  saved.set(KEY, '{not json')
  assert.equal(useSettingsStore().storeSolutions, false)
})

test('a setting saved under the former app name is still loaded', () => {
  saved.set('sumeral:settings', JSON.stringify({ storeSolutions: true }))
  assert.equal(useSettingsStore().storeSolutions, true)
})
