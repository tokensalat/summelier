import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COMMANDS,
  DEFAULT_LEADER,
  commandHint,
  commandStep,
  defaultKeys,
  dockHint,
  idleHint,
  inputStep,
  leaderEdit,
  leaderHit,
  validKeys,
  validLeader,
  type CmdAction,
  type CmdState,
  type HintPart,
  type InputSnapshot,
  type InputStep,
  type PendingCmd,
} from '../src/commands.ts'

const keys = defaultKeys()
const awaiting: PendingCmd = { cmd: 'await' }

const snapshot = (over: Partial<InputSnapshot>): InputSnapshot => ({
  cmd: null,
  text: '',
  caret: 0,
  selectionCollapsed: true,
  inputType: 'insertText',
  data: null,
  isComposing: false,
  ...over,
})

interface Typing {
  cmd: CmdState
  text: string
  caret: number
}

/** The typing state after `step` for `key`: the step's edit, or the key itself when it goes through. */
function apply(typing: Typing, key: string, step: InputStep): Typing {
  if (step.edit) return { cmd: step.cmd, ...step.edit }
  if (step.prevent) return { ...typing, cmd: step.cmd }
  const { text, caret } = typing
  return { cmd: step.cmd, text: text.slice(0, caret) + key + text.slice(caret), caret: caret + 1 }
}

/** A hint as plain text, keys as typed. */
function hintText(parts: readonly HintPart[]): string {
  return parts.map((part) => (typeof part === 'string' ? part : part.key)).join('')
}

test('the default keys are p, /, c and d', () => {
  assert.deepEqual(defaultKeys(), { paste: 'p', search: '/', clear: 'c', remove: 'd' })
})

test('every command has a default key', () => {
  assert.deepEqual(
    COMMANDS.map((c) => c.id),
    ['paste', 'search', 'clear', 'remove'],
  )
})

test('the default leader is two commas', () => {
  assert.equal(DEFAULT_LEADER, ',,')
})

test('a leader of two or three symbols is valid', () => {
  for (const leader of [',,', ';;', '<<', ',,,', '\\\\']) assert.equal(validLeader(leader), true)
})

test('a leader must have two or three characters', () => {
  for (const leader of ['', ',', ',,,,']) assert.equal(validLeader(leader), false)
})

test('a leader may not contain letters, digits or whitespace', () => {
  for (const leader of ['a,', ',1', ', ', ',\t', 'é,']) assert.equal(validLeader(leader), false)
})

test('the default keys are valid', () => {
  assert.equal(validKeys(defaultKeys()), true)
})

test('a command key must be exactly one non-whitespace character', () => {
  for (const bad of ['', 'pp', ' ', 'p ']) {
    assert.equal(validKeys({ ...keys, paste: bad }), false)
  }
})

test('two commands may not share a key', () => {
  assert.equal(validKeys({ ...keys, search: 'p' }), false)
})

test('a key map missing a command is invalid', () => {
  assert.equal(validKeys({ search: '/', clear: 'c', remove: 'd' }), false)
})

test('a leader counts as hit when the typed character completes it', () => {
  assert.equal(leaderHit('a,', 2, ',', ',,'), true)
})

test('a leader is not hit by a single character typed after a letter', () => {
  assert.equal(leaderHit('a', 1, ',', ',,'), false)
})

test('a leader is hit at the start of the input', () => {
  assert.equal(leaderHit(',', 1, ',', ',,'), true)
})

test('a leader looks only at the text before the caret', () => {
  assert.equal(leaderHit('a,b', 1, ',', ',,'), false)
})

test('a typed p after nothing starts no command', () => {
  assert.deepEqual(commandStep(null, 'p', keys), { state: null, action: null })
})

test('p after the leader waits for a handle', () => {
  assert.deepEqual(commandStep(awaiting, 'p', keys), { state: { cmd: 'paste' }, action: null })
})

test('d after the leader waits for a handle to delete', () => {
  assert.deepEqual(commandStep(awaiting, 'd', keys), { state: { cmd: 'remove' }, action: null })
})

test('/ after the leader searches history at once', () => {
  assert.deepEqual(commandStep(awaiting, '/', keys), { state: null, action: { type: 'search' } })
})

test('c after the leader clears at once', () => {
  assert.deepEqual(commandStep(awaiting, 'c', keys), { state: null, action: { type: 'clear' } })
})

test('a key that is no command cancels after the leader', () => {
  assert.deepEqual(commandStep(awaiting, 'x', keys), { state: null, action: null })
})

test('Escape cancels after the leader', () => {
  assert.deepEqual(commandStep(awaiting, 'Escape', keys), { state: null, action: null })
})

test('the command keys come from the given map', () => {
  const custom = { ...keys, paste: 'g' }
  assert.deepEqual(commandStep(awaiting, 'g', custom), { state: { cmd: 'paste' }, action: null })
  assert.deepEqual(commandStep(awaiting, 'p', custom), { state: null, action: null })
})

test('a handle after paste is kept and waits for its form', () => {
  assert.deepEqual(commandStep({ cmd: 'paste' }, '2', keys), {
    state: { cmd: 'paste', handle: '2' },
    action: null,
  })
})

test('a key that is no handle cancels a paste', () => {
  assert.deepEqual(commandStep({ cmd: 'paste' }, '-', keys), { state: null, action: null })
  assert.deepEqual(commandStep({ cmd: 'paste' }, 'Enter', keys), { state: null, action: null })
})

test('n, b and d after a handle paste the name, body and definition', () => {
  const picked = { cmd: 'paste' as const, handle: 'a' }
  assert.deepEqual(commandStep(picked, 'n', keys), {
    state: null,
    action: { type: 'paste', handle: 'a', form: 'name' },
  })
  assert.deepEqual(commandStep(picked, 'b', keys), {
    state: null,
    action: { type: 'paste', handle: 'a', form: 'body' },
  })
  assert.deepEqual(commandStep(picked, 'd', keys), {
    state: null,
    action: { type: 'paste', handle: 'a', form: 'def' },
  })
})

test('Enter or Space after a handle pastes with the default form', () => {
  const picked = { cmd: 'paste' as const, handle: '2' }
  assert.deepEqual(commandStep(picked, 'Enter', keys), {
    state: null,
    action: { type: 'paste', handle: '2' },
  })
  assert.deepEqual(commandStep(picked, ' ', keys), {
    state: null,
    action: { type: 'paste', handle: '2' },
  })
})

test('another key after a handle cancels the paste', () => {
  const picked = { cmd: 'paste' as const, handle: '2' }
  assert.deepEqual(commandStep(picked, 'x', keys), { state: null, action: null })
  assert.deepEqual(commandStep(picked, 'Escape', keys), { state: null, action: null })
})

test('a handle after delete removes that variable', () => {
  assert.deepEqual(commandStep({ cmd: 'remove' }, '2', keys), {
    state: null,
    action: { type: 'remove', handle: '2' },
  })
})

test('a key that is no handle cancels a delete', () => {
  assert.deepEqual(commandStep({ cmd: 'remove' }, '-', keys), { state: null, action: null })
  assert.deepEqual(commandStep({ cmd: 'remove' }, 'Enter', keys), { state: null, action: null })
})

test('the hint for an awaited command lists the keys and the leader as keycaps', () => {
  assert.deepEqual(commandHint(awaiting, ',,', keys), [
    { key: ',,' },
    ' then ',
    { key: 'p' },
    ' paste · ',
    { key: '/' },
    ' search · ',
    { key: 'c' },
    ' clear · ',
    { key: 'd' },
    ' delete · ',
    { key: 'Esc' },
    ' cancels',
  ])
})

test('the hint for an awaited command shows the given leader and keys', () => {
  const custom = { ...keys, paste: 'g' }
  assert.match(hintText(commandHint(awaiting, ';;', custom)), /^;; then g paste · /)
})

test('the hint for a paste asks for a variable by handle ranges', () => {
  assert.deepEqual(commandHint({ cmd: 'paste' }, ',,', keys), [
    'paste: pick a variable (',
    { key: '1' },
    '–',
    { key: '9' },
    ', ',
    { key: '0' },
    ', ',
    { key: 'a' },
    '–',
    { key: 'z' },
    ')',
  ])
})

test('the hint for a paste with a handle asks for the form', () => {
  assert.deepEqual(commandHint({ cmd: 'paste', handle: '2' }, ',,', keys), [
    'paste ',
    { key: '2' },
    ': ',
    { key: 'n' },
    ' name · ',
    { key: 'b' },
    ' body · ',
    { key: 'd' },
    ' definition · ',
    { key: 'Enter' },
    ' default',
  ])
})

test('the hint for a delete asks for a variable by handle ranges', () => {
  assert.deepEqual(commandHint({ cmd: 'remove' }, ',,', keys), [
    'delete: pick a variable (',
    { key: '1' },
    '–',
    { key: '9' },
    ', ',
    { key: '0' },
    ', ',
    { key: 'a' },
    '–',
    { key: 'z' },
    ')',
  ])
})

test('the dock shows the idle hint when no command is pending', () => {
  assert.deepEqual(dockHint(null, ',,', keys), idleHint(',,'))
})

test('the dock shows the idle hint with the custom leader when no command is pending', () => {
  assert.deepEqual(dockHint(null, ';;;', keys), idleHint(';;;'))
})

test('the dock shows the command hint for each pending state', () => {
  const pending: readonly PendingCmd[] = [
    awaiting,
    { cmd: 'paste' },
    { cmd: 'paste', handle: '2' },
    { cmd: 'remove' },
  ]
  for (const state of pending) {
    assert.deepEqual(dockHint(state, ',,', keys), commandHint(state, ',,', keys))
  }
})

test('the idle hint names the default leader as a keycap', () => {
  assert.deepEqual(idleHint(',,'), [
    'Leader key ',
    { key: ',,' },
    ' — type it, then a command key. Settings → Keyboard lists them.',
  ])
})

test('the idle hint names a custom leader', () => {
  assert.equal(
    hintText(idleHint(';;;')),
    'Leader key ;;; — type it, then a command key. Settings → Keyboard lists them.',
  )
})

test('a leader hit removes the leader typed so far and puts the caret where it was', () => {
  assert.deepEqual(leaderEdit('a,', 2, ',', ',,'), { text: 'a', caret: 1 })
})

test('a leader hit in the middle of the text keeps the text after the caret', () => {
  assert.deepEqual(leaderEdit('12,3', 3, ',', ',,'), { text: '123', caret: 2 })
})

test('a three-symbol leader removes its first two symbols before the caret', () => {
  assert.deepEqual(leaderEdit('a;;', 3, ';', ';;;'), { text: 'a', caret: 1 })
})

test('leaderEdit is null when the typed character does not complete the leader', () => {
  assert.equal(leaderEdit('a', 1, ',', ',,'), null)
})

test('typing the leader at the end of the input removes it and starts a command', () => {
  const step = inputStep(snapshot({ text: 'a,', caret: 2, data: ',' }), keys, DEFAULT_LEADER)
  assert.deepEqual(step, { prevent: true, cmd: { cmd: 'await' }, edit: { text: 'a', caret: 1 } })
})

test('typing the leader in the middle of the input keeps the text after the caret', () => {
  const step = inputStep(snapshot({ text: '12,3', caret: 3, data: ',' }), keys, DEFAULT_LEADER)
  assert.deepEqual(step, { prevent: true, cmd: { cmd: 'await' }, edit: { text: '123', caret: 2 } })
})

test('a three-symbol leader is removed when its last symbol is typed', () => {
  const step = inputStep(snapshot({ text: 'a;;', caret: 3, data: ';' }), keys, ';;;')
  assert.deepEqual(step, { prevent: true, cmd: { cmd: 'await' }, edit: { text: 'a', caret: 1 } })
})

test('a leader typed over a selection is not a leader', () => {
  const step = inputStep(
    snapshot({ text: 'a,', caret: 2, data: ',', selectionCollapsed: false }),
    keys,
    DEFAULT_LEADER,
  )
  assert.deepEqual(step, { prevent: false, cmd: null })
})

test('pasted text never types the leader', () => {
  const step = inputStep(
    snapshot({ text: 'a,', caret: 2, data: ',', inputType: 'insertFromPaste' }),
    keys,
    DEFAULT_LEADER,
  )
  assert.deepEqual(step, { prevent: false, cmd: null })
})

test('a composition never starts a leader', () => {
  const step = inputStep(
    snapshot({ text: 'a,', caret: 2, data: ',', isComposing: true }),
    keys,
    DEFAULT_LEADER,
  )
  assert.deepEqual(step, { prevent: false, cmd: null })
})

test('a typed character that is no leader changes nothing', () => {
  const step = inputStep(snapshot({ text: 'a', caret: 1, data: 'b' }), keys, DEFAULT_LEADER)
  assert.deepEqual(step, { prevent: false, cmd: null })
})

test('after the leader, a composed character ends in the command key', () => {
  const step = inputStep(
    snapshot({
      cmd: awaiting,
      inputType: 'insertCompositionText',
      data: 'Hp',
      isComposing: true,
    }),
    keys,
    DEFAULT_LEADER,
  )
  assert.deepEqual(step, { prevent: true, cmd: { cmd: 'paste' } })
})

test('after the leader, a typed command key is not inserted and starts its command', () => {
  const step = inputStep(snapshot({ cmd: awaiting, data: 'p' }), keys, DEFAULT_LEADER)
  assert.deepEqual(step, { prevent: true, cmd: { cmd: 'paste' } })
})

test('after the leader, a command with no arguments runs at once', () => {
  const step = inputStep(snapshot({ cmd: awaiting, data: '/' }), keys, DEFAULT_LEADER)
  assert.deepEqual(step, { prevent: true, cmd: null, action: { type: 'search' } })
})

test('while a command waits, other input cancels it and is not prevented', () => {
  const step = inputStep(
    snapshot({ cmd: { cmd: 'paste', handle: '2' }, inputType: 'deleteContentBackward' }),
    keys,
    DEFAULT_LEADER,
  )
  assert.deepEqual(step, { prevent: false, cmd: null })
})

test('a line break completes a paste with the default form', () => {
  const step = inputStep(
    snapshot({ cmd: { cmd: 'paste', handle: '2' }, inputType: 'insertLineBreak' }),
    keys,
    DEFAULT_LEADER,
  )
  const action: CmdAction = { type: 'paste', handle: '2' }
  assert.deepEqual(step, { prevent: true, cmd: null, action })
})

test('a line break outside a command changes nothing', () => {
  const step = inputStep(
    snapshot({ text: 'a', caret: 1, inputType: 'insertLineBreak' }),
    keys,
    DEFAULT_LEADER,
  )
  assert.deepEqual(step, { prevent: false, cmd: null })
})

test(',, then p, 2, b pastes the body of a variable, one typed key at a time', () => {
  let typing: Typing = { cmd: null, text: '', caret: 0 }
  let last: InputStep | undefined
  for (const key of [',', ',', 'p', '2', 'b']) {
    last = inputStep(snapshot({ ...typing, data: key }), keys, DEFAULT_LEADER)
    typing = apply(typing, key, last)
  }
  assert.deepEqual(last?.action, { type: 'paste', handle: '2', form: 'body' })
  assert.deepEqual(typing, { cmd: null, text: '', caret: 0 })
})
