import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextTick, ref } from 'vue'
import { useCompletion } from '../src/useCompletion.ts'
import type { Completion } from '../src/completion.ts'
import type { KeyPress } from '../src/keys.ts'

const POOL: readonly Completion[] = [
  { name: 'sin', kind: 'function' },
  { name: 'sinh', kind: 'function' },
  { name: 'sqrt', kind: 'function' },
]

const press = (key: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  isComposing: false,
  ...mods,
})

// a focused input with the caret at the end of `text`: the state a user typing leaves behind
function typing(text: string, options: { blocked?: boolean } = {}) {
  const input = ref('')
  const state = useCompletion(
    input,
    () => POOL,
    () => options.blocked ?? false,
  )
  state.setFocused(true)
  input.value = text
  state.trackSelection(text.length, text.length)
  return { input, ...state }
}

test('typing a name shows its suggestions', () => {
  const { shown } = typing('si')
  assert.deepEqual(
    shown.value.map((c) => c.name),
    ['sin', 'sinh'],
  )
})

test('nothing shows until the input has focus', () => {
  const input = ref('si')
  const state = useCompletion(
    input,
    () => POOL,
    () => false,
  )
  state.trackSelection(2, 2)
  assert.deepEqual(state.shown.value, [])
})

test('nothing shows while text is selected', () => {
  const input = ref('si')
  const state = useCompletion(
    input,
    () => POOL,
    () => false,
  )
  state.setFocused(true)
  state.trackSelection(0, 2)
  assert.deepEqual(state.shown.value, [])
})

test('nothing shows while another mode holds the keys', () => {
  assert.deepEqual(typing('si', { blocked: true }).shown.value, [])
})

test('a composing word is read from the text it is set to, not only from a model update', () => {
  const { input, shown, trackSelection } = typing('')
  input.value = 'sq'
  trackSelection(2, 2)
  assert.deepEqual(
    shown.value.map((c) => c.name),
    ['sqrt'],
  )
})

test('a recall hides the suggestions until the text changes', async () => {
  const { input, shown, markRecalled, trackSelection } = typing('si')
  markRecalled()
  assert.equal(shown.value.length, 0)
  input.value = 'sin'
  trackSelection(3, 3)
  await nextTick()
  assert.deepEqual(
    shown.value.map((c) => c.name),
    ['sin', 'sinh'],
  )
})

test('Esc hides the suggestions until the text changes, even back to the same text', () => {
  const { input, shown, handleKey, trackSelection } = typing('si')
  assert.deepEqual(handleKey(press('Escape')), { handled: true })
  assert.equal(shown.value.length, 0)
  input.value = 'si'
  input.value = 'sin'
  input.value = 'si'
  trackSelection(2, 2)
  assert.deepEqual(
    shown.value.map((c) => c.name),
    ['sin', 'sinh'],
  )
})

test('an accept inserts the chip and hides the list after it', () => {
  const { input, shown, accept } = typing('si')
  const edit = accept(0)
  assert.deepEqual(edit, { text: 'sin(', caret: 4 })
  assert.equal(input.value, 'sin(')
  assert.equal(shown.value.length, 0)
})

test('an accept with no chips shown changes nothing', () => {
  const { input, accept } = typing('x')
  assert.equal(accept(), undefined)
  assert.equal(input.value, 'x')
})

test('Down picks the first chip and Up the last, and the ends stop', () => {
  const { chosen, handleKey } = typing('si')
  assert.deepEqual(handleKey(press('ArrowDown')), { handled: true })
  assert.equal(chosen.value, 0)
  handleKey(press('ArrowDown'))
  handleKey(press('ArrowDown'))
  assert.equal(chosen.value, 1)
  handleKey(press('ArrowUp'))
  handleKey(press('ArrowUp'))
  assert.equal(chosen.value, 0)
})

test('Up from no choice picks the last chip', () => {
  const { chosen, handleKey } = typing('si')
  handleKey(press('ArrowUp'))
  assert.equal(chosen.value, 1)
})

test('Left and Right are not taken while chips show', () => {
  const { handleKey } = typing('si')
  assert.deepEqual(handleKey(press('ArrowLeft')), { handled: false })
  assert.deepEqual(handleKey(press('ArrowRight')), { handled: false })
})

test('Tab accepts the first chip when none is chosen', () => {
  const { input, handleKey } = typing('si')
  const result = handleKey(press('Tab'))
  assert.equal(result.handled, true)
  assert.equal(result.edit?.text, 'sin(')
  assert.equal(input.value, 'sin(')
})

test('Enter submits unless a chip was chosen', () => {
  const { handleKey } = typing('si')
  assert.deepEqual(handleKey(press('Enter')), { handled: false })
  handleKey(press('ArrowDown'))
  assert.equal(handleKey(press('Enter')).edit?.text, 'sin(')
})

test('keys pass through when no chips show', () => {
  const { handleKey } = typing('x')
  assert.deepEqual(handleKey(press('Tab')), { handled: false })
})

test('a new name clears the choice', async () => {
  const { input, chosen, handleKey } = typing('si')
  handleKey(press('ArrowDown'))
  input.value = 'sq'
  await nextTick()
  assert.equal(chosen.value, null)
})
