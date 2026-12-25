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

test('hints are shown by default', () => {
  assert.equal(useSettingsStore().showHints, true)
})

test('a hidden-hints setting is saved and restored', async () => {
  useSettingsStore().showHints = false
  await nextTick()
  assert.equal(JSON.parse(saved.get(KEY) ?? '{}').showHints, false)

  setActivePinia(createPinia()) // a fresh "page load"
  assert.equal(useSettingsStore().showHints, false)
})

test('a saved showHints that is not a boolean falls back to shown', () => {
  saved.set(KEY, JSON.stringify({ showHints: 'no' }))
  assert.equal(useSettingsStore().showHints, true)
})

test('a payload saved before showHints existed loads with hints shown', () => {
  saved.set(KEY, JSON.stringify({ storeSolutions: true, pasteForm: 'body' }))
  assert.equal(useSettingsStore().showHints, true)
})

test('a payload saved before showHints existed is written in full on the next save', async () => {
  saved.set(KEY, JSON.stringify({ storeSolutions: true, pasteForm: 'body' }))
  useSettingsStore().storeSolutions = false
  await nextTick()
  assert.deepEqual(JSON.parse(saved.get(KEY) ?? '{}'), {
    storeSolutions: false,
    pasteForm: 'body',
    showHints: true,
    angle: 'rad',
    leader: ',,',
    commandKeys: { paste: 'p', search: '/', clear: 'c', remove: 'd' },
  })
})

test('a payload saved under the former app name before showHints existed loads with hints shown', () => {
  saved.set('sumeral:settings', JSON.stringify({ storeSolutions: true, pasteForm: 'body' }))
  const settings = useSettingsStore()
  assert.equal(settings.showHints, true)
  assert.equal(settings.pasteForm, 'body')
})

test('a legacy payload saved before showHints existed is written in full on the next save', async () => {
  saved.set('sumeral:settings', JSON.stringify({ storeSolutions: true, pasteForm: 'body' }))
  useSettingsStore().storeSolutions = false
  await nextTick()
  assert.deepEqual(JSON.parse(saved.get(KEY) ?? '{}'), {
    storeSolutions: false,
    pasteForm: 'body',
    showHints: true,
    angle: 'rad',
    leader: ',,',
    commandKeys: { paste: 'p', search: '/', clear: 'c', remove: 'd' },
  })
})

test('changes are saved and restored', async () => {
  useSettingsStore().storeSolutions = true
  await nextTick()
  assert.deepEqual(JSON.parse(saved.get(KEY) ?? '{}'), {
    storeSolutions: true,
    pasteForm: 'name',
    showHints: true,
    angle: 'rad',
    leader: ',,',
    commandKeys: { paste: 'p', search: '/', clear: 'c', remove: 'd' },
  })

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

test('a variable pastes as its name by default', () => {
  assert.equal(useSettingsStore().pasteForm, 'name')
})

test('the paste form is saved and restored', async () => {
  useSettingsStore().pasteForm = 'def'
  await nextTick()
  assert.deepEqual(JSON.parse(saved.get(KEY) ?? '{}'), {
    storeSolutions: false,
    pasteForm: 'def',
    showHints: true,
    angle: 'rad',
    leader: ',,',
    commandKeys: { paste: 'p', search: '/', clear: 'c', remove: 'd' },
  })

  setActivePinia(createPinia()) // a fresh "page load"
  assert.equal(useSettingsStore().pasteForm, 'def')
})

test('an unknown saved paste form falls back to name', () => {
  saved.set(KEY, JSON.stringify({ pasteForm: 'shout' }))
  assert.equal(useSettingsStore().pasteForm, 'name')
})

test('the leader is two commas by default', () => {
  assert.equal(useSettingsStore().leader, ',,')
})

test('the command keys are p, /, c and d by default', () => {
  assert.deepEqual(useSettingsStore().commandKeys, {
    paste: 'p',
    search: '/',
    clear: 'c',
    remove: 'd',
  })
})

test('the leader and command keys are saved and restored', async () => {
  const settings = useSettingsStore()
  settings.leader = ';;'
  settings.commandKeys.paste = 'g'
  await nextTick()

  setActivePinia(createPinia()) // a fresh "page load"
  const restored = useSettingsStore()
  assert.equal(restored.leader, ';;')
  assert.equal(restored.commandKeys.paste, 'g')
  assert.equal(restored.activeLeader, ';;')
})

test('an invalid saved leader falls back to the default', () => {
  saved.set(KEY, JSON.stringify({ leader: 'a' }))
  assert.equal(useSettingsStore().leader, ',,')
})

test('a saved leader that is not a string falls back to the default', () => {
  saved.set(KEY, JSON.stringify({ leader: 7 }))
  assert.equal(useSettingsStore().leader, ',,')
})

test('invalid saved command keys fall back to the defaults', () => {
  saved.set(
    KEY,
    JSON.stringify({ commandKeys: { paste: 'p', search: 'p', clear: 'c', remove: 'd' } }),
  )
  assert.deepEqual(useSettingsStore().commandKeys, {
    paste: 'p',
    search: '/',
    clear: 'c',
    remove: 'd',
  })
})

test('a command missing from the saved keys gets its default and keeps the others', () => {
  saved.set(KEY, JSON.stringify({ commandKeys: { paste: 'g' } }))
  assert.deepEqual(useSettingsStore().commandKeys, {
    paste: 'g',
    search: '/',
    clear: 'c',
    remove: 'd',
  })
})

test('a saved key that is not one non-space character falls back to that command default', () => {
  saved.set(KEY, JSON.stringify({ commandKeys: { paste: 'pp', search: ' ', clear: 'x' } }))
  assert.deepEqual(useSettingsStore().commandKeys, {
    paste: 'p',
    search: '/',
    clear: 'x',
    remove: 'd',
  })
})

test('a saved key that duplicates another default makes all the keys defaults', () => {
  saved.set(KEY, JSON.stringify({ commandKeys: { paste: 'c' } }))
  assert.deepEqual(useSettingsStore().commandKeys, {
    paste: 'p',
    search: '/',
    clear: 'c',
    remove: 'd',
  })
})

test('a saved command key for an unknown command is dropped', () => {
  saved.set(KEY, JSON.stringify({ commandKeys: { paste: 'g', bogus: 'z' } }))
  assert.deepEqual(Object.keys(useSettingsStore().commandKeys).sort(), [
    'clear',
    'paste',
    'remove',
    'search',
  ])
})

test('keyInvalid flags an empty key and a key another command uses', () => {
  const settings = useSettingsStore()
  settings.commandKeys.paste = ''
  assert.equal(settings.keyInvalid('paste'), true)

  settings.commandKeys.paste = 'c'
  assert.equal(settings.keyInvalid('paste'), true)
  assert.equal(settings.keyInvalid('clear'), true)
  assert.equal(settings.keyInvalid('search'), false)
})

test('keyInvalid is false for each default key', () => {
  const settings = useSettingsStore()
  for (const id of ['paste', 'search', 'clear', 'remove'] as const) {
    assert.equal(settings.keyInvalid(id), false)
  }
})

test('an invalid live leader is ignored until it is fixed', () => {
  const settings = useSettingsStore()
  settings.leader = 'a'
  assert.equal(settings.leaderOk, false)
  assert.equal(settings.activeLeader, ',,')

  settings.leader = ';;'
  assert.equal(settings.leaderOk, true)
  assert.equal(settings.activeLeader, ';;')
})

test('an invalid live command key is ignored until it is fixed', () => {
  const settings = useSettingsStore()
  settings.commandKeys.paste = ''
  assert.equal(settings.keysOk, false)
  assert.deepEqual(settings.activeKeys, { paste: 'p', search: '/', clear: 'c', remove: 'd' })

  settings.commandKeys.paste = 'g'
  assert.equal(settings.keysOk, true)
  assert.equal(settings.activeKeys.paste, 'g')
})

test('resetKeyboard restores the default leader and keys', async () => {
  const settings = useSettingsStore()
  settings.leader = ';;'
  settings.commandKeys.paste = 'g'
  settings.resetKeyboard()
  await nextTick()
  assert.equal(settings.leader, ',,')
  assert.equal(settings.commandKeys.paste, 'p')
})

test('angles are in radians by default', () => {
  assert.equal(useSettingsStore().angle, 'rad')
})

test('a degree setting is saved and restored', async () => {
  useSettingsStore().angle = 'deg'
  await nextTick()
  assert.equal(JSON.parse(saved.get(KEY) ?? '{}').angle, 'deg')

  setActivePinia(createPinia()) // a fresh "page load"
  assert.equal(useSettingsStore().angle, 'deg')
})

test('an angle that is not radians or degrees falls back to radians', () => {
  saved.set(KEY, JSON.stringify({ angle: 'grad' }))
  assert.equal(useSettingsStore().angle, 'rad')
})

test('toggleAngle flips between radians and degrees', () => {
  const settings = useSettingsStore()
  settings.toggleAngle()
  assert.equal(settings.angle, 'deg')
  settings.toggleAngle()
  assert.equal(settings.angle, 'rad')
})
