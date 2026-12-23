import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  completionKeyAction,
  editorKeyAction,
  finderKeyAction,
  finderRows,
  type EditorState,
  type KeyPress,
} from '../src/keys.ts'

const press = (key: string, mods: Partial<Omit<KeyPress, 'key'>> = {}): KeyPress => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  isComposing: false,
  ...mods,
})

const caret = (text: string, start = 0, end = start): EditorState => ({ text, start, end })

test('Enter submits the input', () => {
  assert.deepEqual(editorKeyAction(press('Enter'), caret('1+1')), { type: 'submit' })
})

test('Shift+Enter, Ctrl+Enter, Alt+Enter and Meta+Enter are left to the browser', () => {
  for (const mods of [{ shiftKey: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
    assert.deepEqual(editorKeyAction(press('Enter', mods), caret('1+1')), { type: 'none' })
  }
})

test('keys pressed during IME composition are ignored', () => {
  const composing = { isComposing: true }
  assert.deepEqual(editorKeyAction(press('Enter', composing), caret('1')), { type: 'none' })
  assert.deepEqual(editorKeyAction(press('ArrowUp', composing), caret('1')), { type: 'none' })
})

test('Up steps back in history from the first line', () => {
  assert.deepEqual(editorKeyAction(press('ArrowUp'), caret('1+1')), { type: 'step', dir: 1 })
  assert.deepEqual(editorKeyAction(press('ArrowUp'), caret('ab\ncd', 1)), {
    type: 'step',
    dir: 1,
  })
})

test('Up moves within a multi-line input when the caret is below the first line', () => {
  assert.deepEqual(editorKeyAction(press('ArrowUp'), caret('ab\ncd', 3)), { type: 'none' })
})

test('Down steps forward in history from the last line', () => {
  assert.deepEqual(editorKeyAction(press('ArrowDown'), caret('1+1')), { type: 'step', dir: -1 })
  assert.deepEqual(editorKeyAction(press('ArrowDown'), caret('ab\ncd', 4)), {
    type: 'step',
    dir: -1,
  })
})

test('Down moves within a multi-line input when the caret is above the last line', () => {
  assert.deepEqual(editorKeyAction(press('ArrowDown'), caret('ab\ncd', 1)), { type: 'none' })
})

test('Up checks the selection start and Down the selection end', () => {
  const spanning = caret('ab\ncd', 1, 4)
  assert.deepEqual(editorKeyAction(press('ArrowUp'), spanning), { type: 'step', dir: 1 })
  assert.deepEqual(editorKeyAction(press('ArrowDown'), spanning), { type: 'step', dir: -1 })
})

test('Up looks only at the selection start, Down only at the selection end', () => {
  const startOnSecondLine = caret('ab\ncd', 3, 4)
  assert.deepEqual(editorKeyAction(press('ArrowUp'), startOnSecondLine), { type: 'none' })
  assert.deepEqual(editorKeyAction(press('ArrowDown'), startOnSecondLine), {
    type: 'step',
    dir: -1,
  })

  const endOnFirstLine = caret('ab\ncd', 0, 1)
  assert.deepEqual(editorKeyAction(press('ArrowUp'), endOnFirstLine), { type: 'step', dir: 1 })
  assert.deepEqual(editorKeyAction(press('ArrowDown'), endOnFirstLine), { type: 'none' })
})

test('Up and Down with a modifier are left to the browser', () => {
  assert.deepEqual(editorKeyAction(press('ArrowUp', { shiftKey: true }), caret('1')), {
    type: 'none',
  })
  assert.deepEqual(editorKeyAction(press('ArrowDown', { altKey: true }), caret('1')), {
    type: 'none',
  })
})

test('Escape does nothing in the input', () => {
  assert.deepEqual(editorKeyAction(press('Escape'), caret('1')), { type: 'none' })
})

test('the finder moves to older matches on Up and Ctrl+R', () => {
  assert.deepEqual(finderKeyAction(press('ArrowUp')), { type: 'moveSearch', dir: 1 })
  assert.deepEqual(finderKeyAction(press('r', { ctrlKey: true })), {
    type: 'moveSearch',
    dir: 1,
  })
})

test('the finder moves to newer matches on Down', () => {
  assert.deepEqual(finderKeyAction(press('ArrowDown')), { type: 'moveSearch', dir: -1 })
})

test('the finder ignores modifiers on Up, as before', () => {
  assert.deepEqual(finderKeyAction(press('ArrowUp', { shiftKey: true })), {
    type: 'moveSearch',
    dir: 1,
  })
})

test('Enter in the finder accepts the selected match', () => {
  assert.deepEqual(finderKeyAction(press('Enter')), { type: 'accept' })
})

test('Escape in the finder closes it', () => {
  assert.deepEqual(finderKeyAction(press('Escape')), { type: 'close' })
})

test('other keys in the finder are left to the search field', () => {
  assert.deepEqual(finderKeyAction(press('a')), { type: 'none' })
  assert.deepEqual(finderKeyAction(press('ArrowLeft')), { type: 'none' })
})

test('finder keys during IME composition are ignored', () => {
  assert.deepEqual(finderKeyAction(press('Enter', { isComposing: true })), { type: 'none' })
})

test('finderRows lists the newest match at the bottom of the window', () => {
  const hits = [{ n: 0 }, { n: 1 }, { n: 2 }]
  assert.deepEqual(finderRows(hits, 0, 8), [
    { n: 2, i: 2 },
    { n: 1, i: 1 },
    { n: 0, i: 0 },
  ])
})

test('finderRows keeps the selected match inside the window', () => {
  const hits = Array.from({ length: 20 }, (_, n) => ({ n }))
  const rows = finderRows(hits, 10, 8)
  assert.equal(rows[0].i, 10) // the selected match sits at the top, scrolled into view
  assert.equal(rows.at(-1)?.i, 3)
  assert.equal(rows.length, 8)
})

test('finderRows of no matches is empty', () => {
  assert.deepEqual(finderRows([], 0, 8), [])
})

test('Down and Up choose a name suggestion, Down forwards and Up back', () => {
  assert.deepEqual(completionKeyAction(press('ArrowDown'), false), { type: 'move', dir: 1 })
  assert.deepEqual(completionKeyAction(press('ArrowUp'), true), { type: 'move', dir: -1 })
})

test('Left and Right stay with the caret while suggestions show', () => {
  assert.deepEqual(completionKeyAction(press('ArrowRight'), false), { type: 'none' })
  assert.deepEqual(completionKeyAction(press('ArrowLeft'), true), { type: 'none' })
})

test('a shifted arrow keeps its usual meaning, not the suggestion move', () => {
  assert.deepEqual(completionKeyAction(press('ArrowUp', { shiftKey: true }), false), {
    type: 'none',
  })
})

test('Tab accepts a suggestion, Shift+Tab keeps moving focus', () => {
  assert.deepEqual(completionKeyAction(press('Tab'), false), { type: 'accept' })
  assert.deepEqual(completionKeyAction(press('Tab', { shiftKey: true }), false), { type: 'none' })
})

test('Enter accepts only a suggestion the user chose with the arrows', () => {
  assert.deepEqual(completionKeyAction(press('Enter'), true), { type: 'accept' })
  assert.deepEqual(completionKeyAction(press('Enter'), false), { type: 'none' })
})

test('Shift+Enter is a newline even with a suggestion chosen', () => {
  assert.deepEqual(completionKeyAction(press('Enter', { shiftKey: true }), true), { type: 'none' })
})

test('Escape dismisses the suggestions', () => {
  assert.deepEqual(completionKeyAction(press('Escape'), false), { type: 'dismiss' })
})

test('other keys, and keys during IME composition, are not suggestion keys', () => {
  assert.deepEqual(completionKeyAction(press('a'), false), { type: 'none' })
  assert.deepEqual(completionKeyAction(press('Tab', { isComposing: true }), false), {
    type: 'none',
  })
})
