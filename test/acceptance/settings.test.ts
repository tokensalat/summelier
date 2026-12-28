import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextTick } from 'vue'
import { useSettingsStore } from '../../src/stores/settings.ts'
import { freshApp, outputs } from './harness.ts'
import { defaultKeys, DEFAULT_LEADER } from '../../src/commands.ts'

const KEY = 'summelier:settings'
const LEGACY_KEY = 'sumeral:settings'

test('solutions are not stored by default', async () => {
  const { calc, run } = freshApp()
  const [entry] = await run(['x+2 = 4'])
  assert.deepEqual(outputs([entry]), ['x = 2'])
  assert.equal(calc.vars.x, undefined)
})

test('with storeSolutions on, a solved unknown is stored and used by later lines', async () => {
  const { calc, run } = freshApp()
  useSettingsStore().storeSolutions = true
  await run(['x+2 = 4'])
  assert.equal(calc.vars.x, '2')
  assert.deepEqual(outputs(await run(['x*3'])), ['6'])
})

test('the storeSolutions setting survives a reload', async () => {
  const { storage, reload } = freshApp()
  useSettingsStore().storeSolutions = true
  await nextTick()
  assert.deepEqual(JSON.parse(storage.get(KEY) ?? '{}'), {
    storeSolutions: true,
    pasteForm: 'name',
    showHints: true,
    angle: 'rad',
    leader: DEFAULT_LEADER,
    commandKeys: defaultKeys(),
  })

  const { settings } = await reload()
  assert.equal(settings.storeSolutions, true)
})

test('turning the setting off persists as off', async () => {
  const { storage, reload } = freshApp()
  const settingsBefore = useSettingsStore()
  settingsBefore.storeSolutions = true
  await nextTick()
  settingsBefore.storeSolutions = false
  await nextTick()
  assert.deepEqual(JSON.parse(storage.get(KEY) ?? '{}'), {
    storeSolutions: false,
    pasteForm: 'name',
    showHints: true,
    angle: 'rad',
    leader: DEFAULT_LEADER,
    commandKeys: defaultKeys(),
  })

  const { settings } = await reload()
  assert.equal(settings.storeSolutions, false)
})

test('a setting saved under the former app name is loaded', async () => {
  const { storage, reload } = freshApp()
  storage.set(LEGACY_KEY, JSON.stringify({ storeSolutions: true }))
  const { settings } = await reload()
  assert.equal(settings.storeSolutions, true)
})

test('the current key wins over the former app name', async () => {
  const { storage, reload } = freshApp()
  storage.set(LEGACY_KEY, JSON.stringify({ storeSolutions: true }))
  storage.set(KEY, JSON.stringify({ storeSolutions: false }))
  const { settings } = await reload()
  assert.equal(settings.storeSolutions, false)
})

test('a corrupt saved value falls back to the default', async () => {
  const { storage, reload } = freshApp()
  storage.set(KEY, '{not json')
  const { settings } = await reload()
  assert.equal(settings.storeSolutions, false)
})

test('calc variables, history and settings persist together through a reload', async () => {
  const { run, reload } = freshApp()
  useSettingsStore().storeSolutions = true
  await run(['x = 2+4', 'y+2 = 4'])
  assert.equal(outputs(await run(['x*2']))[0], '12')

  const { calc, settings } = await reload()
  assert.equal(settings.storeSolutions, true)
  assert.equal(calc.vars.x, '2 + 4')
  assert.equal(calc.vars.y, '2')
  assert.deepEqual(
    calc.history.map((entry) => entry.input),
    ['x = 2+4', 'y+2 = 4', 'x*2'],
  )
})

test('the paste form survives a reload', async () => {
  const { storage, reload } = freshApp()
  useSettingsStore().pasteForm = 'body'
  await nextTick()
  assert.deepEqual(JSON.parse(storage.get(KEY) ?? '{}'), {
    storeSolutions: false,
    pasteForm: 'body',
    showHints: true,
    angle: 'rad',
    leader: DEFAULT_LEADER,
    commandKeys: defaultKeys(),
  })

  const { settings } = await reload()
  assert.equal(settings.pasteForm, 'body')
})
