import { HANDLES, type PasteForm, type TextEdit } from './recall.ts'

export type CommandId = 'paste' | 'search' | 'clear' | 'remove'

export interface CommandSpec {
  readonly id: CommandId
  /** the default key typed after the leader */
  readonly key: string
  readonly label: string
  /** the command's name in the dock hint */
  readonly verb: string
  /** what the command takes after its key, in shorthand, for the Settings reference */
  readonly usage: string
}

export const COMMANDS: readonly CommandSpec[] = [
  {
    id: 'paste',
    key: 'p',
    label: 'Paste variable',
    verb: 'paste',
    usage: '<handle> [n|b|d]',
  },
  { id: 'search', key: '/', label: 'Search history', verb: 'search', usage: '' },
  {
    id: 'clear',
    key: 'c',
    label: 'Clear history (plots on Graph)',
    verb: 'clear',
    usage: '',
  },
  {
    id: 'remove',
    key: 'd',
    label: 'Delete variable',
    verb: 'delete',
    usage: '<handle>',
  },
]

export const DEFAULT_LEADER = ',,'

export function defaultKeys(): Record<CommandId, string> {
  // Object.fromEntries cannot see that COMMANDS lists every CommandId once
  return Object.fromEntries(COMMANDS.map((c) => [c.id, c.key])) as Record<CommandId, string>
}

/** Two or three symbols: nothing that types as a letter, digit or space. */
export function validLeader(leader: string): boolean {
  const symbols = [...leader]
  return (
    symbols.length >= 2 && symbols.length <= 3 && symbols.every((c) => /^[^\s\p{L}\p{N}]$/u.test(c))
  )
}

/** A command key is exactly one non-whitespace character. */
export const isKey = (value: unknown): value is string =>
  typeof value === 'string' && /^\S$/u.test(value)

/** True when command `id` has no usable key: not a key, or the key another command uses. */
export function invalidKey(keys: Partial<Record<CommandId, unknown>>, id: CommandId): boolean {
  const key = keys[id]
  return !isKey(key) || COMMANDS.some((c) => c.id !== id && keys[c.id] === key)
}

/** Every command has its own single non-whitespace character. */
export function validKeys(
  keys: Partial<Record<CommandId, unknown>>,
): keys is Record<CommandId, string> {
  return COMMANDS.every((c) => !invalidKey(keys, c.id))
}

/** True when the typed character `data` completes `leader` just before the caret. */
export function leaderHit(text: string, caret: number, data: string, leader: string): boolean {
  return (text.slice(0, caret) + data).endsWith(leader)
}

/** The leader's symbols typed before its last one are removed; null when `data` completes no leader. */
export function leaderEdit(
  text: string,
  caret: number,
  data: string,
  leader: string,
): TextEdit | null {
  if (!leaderHit(text, caret, data, leader)) return null
  const typed = [...leader].slice(0, -1).join('')
  const start = caret - typed.length
  return { text: text.slice(0, start) + text.slice(caret), caret: start }
}

/**
 * Where a command stands: `await` after the leader until a command key comes; a paste then takes
 * a handle and a form, a delete takes a handle. Commands without arguments never wait.
 */
export type CmdState =
  null | { cmd: 'await' } | { cmd: 'paste'; handle?: string } | { cmd: 'remove' }

export type CmdAction =
  | { type: 'search' }
  | { type: 'clear' }
  | { type: 'remove'; handle: string }
  | { type: 'paste'; handle: string; form?: PasteForm }

export interface CmdStep {
  state: CmdState
  action: CmdAction | null
}

/** A beforeinput event with the input's state at that moment. */
export interface InputSnapshot {
  cmd: CmdState
  text: string
  caret: number
  selectionCollapsed: boolean
  inputType: string
  data: string | null
  isComposing: boolean
}

/** What to do with a beforeinput event: cancel it or not, then the new command state and edits. */
export interface InputStep {
  prevent: boolean
  cmd: CmdState
  edit?: TextEdit
  action?: CmdAction
}

const CANCELLED: CmdStep = { state: null, action: null }
const FORM_KEYS = new Map<string, PasteForm>([
  ['n', 'name'],
  ['b', 'body'],
  ['d', 'def'],
])

const isHandle = (key: string) => [...HANDLES].includes(key)

function afterLeader(key: string, keys: Record<CommandId, string>): CmdStep {
  const id = COMMANDS.find((c) => keys[c.id] === key)?.id
  switch (id) {
    case 'paste':
      return { state: { cmd: 'paste' }, action: null }
    case 'remove':
      return { state: { cmd: 'remove' }, action: null }
    case 'search':
      return { state: null, action: { type: 'search' } }
    case 'clear':
      return { state: null, action: { type: 'clear' } }
    case undefined:
      return CANCELLED
  }
}

function pasteHandle(key: string): CmdStep {
  return isHandle(key) ? { state: { cmd: 'paste', handle: key }, action: null } : CANCELLED
}

function pasteForm(handle: string, key: string): CmdStep {
  if (key === 'Enter' || key === ' ') return { state: null, action: { type: 'paste', handle } }
  const form = FORM_KEYS.get(key)
  return form ? { state: null, action: { type: 'paste', handle, form } } : CANCELLED
}

/** Advances the command after one typed key, or Enter or Escape; anything unexpected cancels. */
export function commandStep(
  state: CmdState,
  key: string,
  keys: Record<CommandId, string>,
): CmdStep {
  if (state === null) return CANCELLED
  switch (state.cmd) {
    case 'await':
      return afterLeader(key, keys)
    case 'paste':
      return state.handle === undefined ? pasteHandle(key) : pasteForm(state.handle, key)
    case 'remove':
      return isHandle(key) ? { state: null, action: { type: 'remove', handle: key } } : CANCELLED
  }
}

/** Dock hint text: plain strings, and keys that the dock shows as keycaps. */
export type HintPart = string | { key: string }

/** A command that is pending: every state but null. */
export type PendingCmd = Exclude<CmdState, null>

/** The handles, as a range of keycaps: the text between them is plain. */
const HANDLE_RANGES: readonly HintPart[] = [
  { key: '1' },
  '–',
  { key: '9' },
  ', ',
  { key: '0' },
  ', ',
  { key: 'a' },
  '–',
  { key: 'z' },
]

/** What the dock says while a command waits for its next key. */
export function commandHint(
  state: PendingCmd,
  leader: string,
  keys: Record<CommandId, string>,
): HintPart[] {
  switch (state.cmd) {
    case 'await': {
      const choices: HintPart[] = COMMANDS.flatMap((c) => [{ key: keys[c.id] }, ` ${c.verb} · `])
      return [{ key: leader }, ' then ', ...choices, { key: 'Esc' }, ' cancels']
    }
    case 'paste':
      return state.handle === undefined
        ? ['paste: pick a variable (', ...HANDLE_RANGES, ')']
        : [
            'paste ',
            { key: state.handle },
            ': ',
            { key: 'n' },
            ' name · ',
            { key: 'b' },
            ' body · ',
            { key: 'd' },
            ' definition · ',
            { key: 'Enter' },
            ' default',
          ]
    case 'remove':
      return ['delete: pick a variable (', ...HANDLE_RANGES, ')']
  }
}

/** What the dock always says when no command is pending: how to start one. */
export function idleHint(leader: string): HintPart[] {
  return [
    'Leader key ',
    { key: leader },
    ' — type it, then a command key. Settings → Keyboard lists them.',
  ]
}

/** The dock's hint: how to start a command when none is pending, else the pending command's keys. */
export function dockHint(
  cmd: CmdState,
  leader: string,
  keys: Record<CommandId, string>,
): HintPart[] {
  return cmd === null ? idleHint(leader) : commandHint(cmd, leader, keys)
}

/** The key a beforeinput event types: one character, or Enter for a line break. */
function typedKey(inputType: string, data: string | null): string | undefined {
  if (inputType === 'insertLineBreak' || inputType === 'insertParagraph') return 'Enter'
  if (inputType !== 'insertText' || data === null || [...data].length !== 1) return undefined
  return data
}

/** Android composes the typed character, so the last character of a composition is the key. */
function commandKey(input: InputSnapshot): string | undefined {
  if (!input.isComposing && input.inputType !== 'insertCompositionText') {
    return typedKey(input.inputType, input.data)
  }
  return input.data ? [...input.data].at(-1) : undefined
}

/** The default input goes through and no command starts or changes. */
const passThrough = (): InputStep => ({ prevent: false, cmd: null })

/** The leader is typed at rest, a command key while a command waits. */
export function inputStep(
  input: InputSnapshot,
  keys: Record<CommandId, string>,
  leader: string,
): InputStep {
  return input.cmd === null ? leaderStep(input, leader) : commandInputStep(input, keys)
}

function leaderStep(input: InputSnapshot, leader: string): InputStep {
  const key = typedKey(input.inputType, input.data)
  if (input.isComposing || !input.selectionCollapsed || key === undefined) return passThrough()
  const edit = leaderEdit(input.text, input.caret, key, leader)
  return edit ? { prevent: true, cmd: { cmd: 'await' }, edit } : passThrough()
}

function commandInputStep(input: InputSnapshot, keys: Record<CommandId, string>): InputStep {
  const key = commandKey(input)
  // any input that is no key cancels the command and goes through
  if (key === undefined) return passThrough()
  const step = commandStep(input.cmd, key, keys)
  return step.action
    ? { prevent: true, cmd: step.state, action: step.action }
    : { prevent: true, cmd: step.state }
}
