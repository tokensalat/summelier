import { computed, ref, type Ref } from 'vue'
import {
  endsStatement,
  funcOf,
  isEquationOrSet,
  splitStatements,
  type Entry,
  type Vars,
} from './engine.ts'
import { endsInComment, withoutComments } from './cas.ts'

/** Up/Down browse history only when the caret has no further line to move to. */
export const onFirstLine = (text: string, caret: number) => !text.slice(0, caret).includes('\n')
export const onLastLine = (text: string, caret: number) => !text.slice(caret).includes('\n')

/** A past input and what it was ("expr", "def", "eq", "error"). */
export interface Recalled {
  input: string
  kind: string
}

/** Past inputs, newest first, each listed once (at its most recent use). */
export function recent(entries: Recalled[]): Recalled[] {
  const seen = new Set<string>()
  return [...entries]
    .reverse()
    .filter((e) => (seen.has(e.input) ? false : (seen.add(e.input), true)))
}

/** Past inputs containing `query` (case-insensitive), newest first. */
export const matching = (past: Recalled[], query: string) => {
  const q = query.toLowerCase()
  return past.filter((p) => p.input.toLowerCase().includes(q))
}

/** Shell-style recall for an input: arrow-key browsing plus reverse search. */
export function useRecall(entries: () => Recalled[], text: Ref<string>) {
  const past = computed(() => recent(entries()))
  let at = -1 // position while browsing, -1 = the line being typed
  let draft = ''

  /** Older (+1) or newer (-1) input. Returns whether the text changed. */
  function step(dir: 1 | -1) {
    const next = Math.min(Math.max(at + dir, -1), past.value.length - 1)
    if (next === at) return false
    if (at === -1) draft = text.value
    at = next
    text.value = next === -1 ? draft : past.value[next].input
    return true
  }

  /** The user edited or submitted: browsing starts over. */
  const reset = () => {
    at = -1
  }

  const search = ref<{ query: string; skip: number } | null>(null)
  const hits = computed(() => (search.value ? matching(past.value, search.value.query) : []))
  const hit = computed<Recalled | undefined>(
    () => hits.value[Math.min(search.value?.skip ?? 0, hits.value.length - 1)],
  )

  // the Search key pressed while the finder is open must not wipe the query
  const openSearch = () => {
    search.value ??= { query: '', skip: 0 }
  }
  const closeSearch = () => {
    search.value = null
  }

  /** Next older (+1) or newer (-1) match. */
  function moveSearch(dir: 1 | -1) {
    if (!search.value) return
    search.value.skip = Math.min(
      Math.max(search.value.skip + dir, 0),
      Math.max(hits.value.length - 1, 0),
    )
  }

  /** Put a match (default: the selected one) into the text and close the search. */
  function acceptSearch(at?: number) {
    const picked = at === undefined ? hit.value : hits.value[at]
    if (picked !== undefined) {
      text.value = picked.input
      reset()
    }
    closeSearch()
  }

  return { step, reset, search, hits, hit, openSearch, closeSearch, moveSearch, acceptSearch }
}

/** The keys that name a variable's handle, in definition order. */
export const HANDLES = '1234567890abcdefghijklmnopqrstuvwxyz'

/** The handle of the variable at `index` in definition order; none past the last handle. */
export function handleOf(index: number): string | undefined {
  return index >= 0 && index < HANDLES.length ? HANDLES[index] : undefined
}

/** The variable name that holds `handle`, given the names in definition order. */
export function nameAtHandle(names: readonly string[], handle: string): string | undefined {
  const index = [...HANDLES].indexOf(handle)
  return index === -1 ? undefined : names[index]
}

/** What a variable pastes as: its name, its right-hand side, or its full definition. */
export type PasteForm = 'name' | 'body' | 'def'

/** The text that pastes `name` in `form`; a function's body is what follows its `=`. */
export function pasteText(vars: Vars, name: string, form: PasteForm): string {
  if (form === 'name' || !Object.hasOwn(vars, name)) return name
  const fn = funcOf(vars, name)
  if (form === 'def') return fn ? vars[name] : `${name} = ${vars[name]}`
  return fn ? fn.expr.toString() : vars[name]
}

/** A body is code, so the comments of a past input are left out of it; a definition keeps its own. */
const pastedPiece = (form: PasteForm, text: string) =>
  form === 'body' ? withoutComments(text) : text

/**
 * Joins pasted text onto what is typed: definitions start a statement, names and bodies multiply on.
 * After a line with a comment the piece starts a new line, since the comment would take it otherwise.
 */
export function joinPaste(typed: string, form: PasteForm, text: string): string {
  if (!withoutComments(text).trim()) return typed
  const piece = pastedPiece(form, text)
  if (endsInComment(typed)) return `${typed}\n${piece}`
  if (form === 'def')
    return typed.trim() && !endsStatement(typed) ? `${typed}; ${piece}` : typed + piece
  if (form === 'name') {
    return /[A-Za-z_]$/.test(typed) && /^[A-Za-z_]/.test(piece)
      ? `${typed}*${piece}`
      : typed + piece
  }
  return joinBody(typed, piece)
}

/**
 * A body stays one operand in brackets; it multiplies on when what is typed ends in an operand.
 * An opening bracket is closed, as in a call; a comma or equals takes the body as it is.
 */
function joinBody(typed: string, text: string): string {
  const body = typed.trimEnd()
  if (!body || endsStatement(typed) || /[,=]$/.test(body)) return typed + text
  if (body.endsWith('(')) return `${typed}${text})`
  const times = /[\w)]$/.test(body) ? '*' : ''
  return `${typed}${times}(${text})`
}

/** Text with an edit applied, and the caret where the edit leaves it. */
export interface TextEdit {
  text: string
  caret: number
}

/** Pastes `piece` in `form` over text[start:end], as a caret or selection takes it. */
export function pasteAt(
  text: string,
  start: number,
  end: number,
  form: PasteForm,
  piece: string,
): TextEdit {
  if (!withoutComments(piece).trim()) return { text, caret: start }
  const before = text.slice(0, start)
  const after = text.slice(end)
  const inserted = insertedText(before, after, form, piece)
  // an operand right after the piece multiplies on, as one typed next to it would
  const times = /[\w)]$/.test(inserted) && /^[\w(@]/.test(after) ? '*' : ''
  const joined = before + inserted
  return { text: joined + times + after, caret: joined.length }
}

/**
 * What a paste inserts at the caret: a body with text to its right is bracketed unless the left side already did.
 * A caret inside a comment types the piece as it is, so the text after it stays in the comment.
 */
function insertedText(before: string, after: string, form: PasteForm, piece: string): string {
  const body = pastedPiece(form, piece)
  if (endsInComment(before) && after.split('\n')[0].trim() !== '') return body
  const inserted = joinPaste(before, form, body).slice(before.length)
  const onOwnLine = endsInComment(before)
  if (form !== 'body' || after.trim() === '' || onOwnLine || inserted.endsWith(`(${body})`))
    return inserted
  return `(${body})`
}

const ANS_OPERATORS: readonly string[] = ['+', '*', '/', '^', '×', '÷']

/** How an input is typed: the active leader, and whether a result exists yet. */
export interface LeadContext {
  readonly hasAns: boolean
  readonly leader: string
}

/**
 * On an empty input, a lone operator continues the last result, as on a TI: `ans+`. Not when the
 * operator starts the leader, which must reach the command handler as typed.
 */
export function ansLead(before: string, after: string, context: LeadContext): TextEdit | undefined {
  const { hasAns, leader } = context
  if (!hasAns || before !== '' || !ANS_OPERATORS.includes(after) || leader.startsWith(after))
    return undefined
  const text = `ans${after}`
  return { text, caret: text.length }
}

/** A past input with a definition, an equation or several statements joins as a statement, not a body. */
export const recallForm = (input: string): PasteForm =>
  splitStatements(input).length > 1 || isEquationOrSet(input) ? 'def' : 'body'

/** Inserts a tapped text at the caret (or over a selection) and says where the caret lands. */
export type Insert = (text: string, start: number, end: number) => TextEdit

/** A past input: a definition joins at the end as a statement, anything else pastes as a body. */
export function inputInsert(input: string): Insert {
  if (recallForm(input) === 'def') {
    return (text) => {
      const joined = joinPaste(text, 'def', input)
      return { text: joined, caret: joined.length }
    }
  }
  return (text, start, end) => pasteAt(text, start, end, 'body', input)
}

/** A tapped result: a value that is not one plain term is bracketed, so a later ^ or * cannot bind to a part. */
export function resultInsert(piece: string): Insert {
  return (text, start, end) => pasteResultAt(text, start, end, piece)
}

/** The ≈ value repeats the exact result when both print the same, so it is not shown twice. */
const repeatsExact = (entry: Pick<Entry, 'numeric' | 'symbolic' | 'symbolicTex'>) =>
  Boolean(entry.symbolicTex) && entry.numeric === entry.symbolic

export const showsNumeric = (entry: Pick<Entry, 'numeric' | 'symbolic' | 'symbolicTex'>) =>
  Boolean(entry.numeric) && !repeatsExact(entry)

/** What tapping the exact result inserts: the value its hidden ≈ button would have given, else its ans. */
export const exactResultPiece = (entry: Entry): string =>
  repeatsExact(entry) && entry.numeric ? entry.numeric : (entry.ans ?? '')

const PLAIN_TERM = /^[\w.]+$/

/**
 * Pastes a result as a body, bracketed where pasteAt would leave it bare in a bare start of input:
 * no brackets where pasteAt already adds them or a call's brackets already hold it.
 */
export function pasteResultAt(text: string, start: number, end: number, piece: string): TextEdit {
  const before = text.slice(0, start)
  const bareStart =
    text.slice(end).trim() === '' &&
    (before.trim() === '' || endsStatement(before) || /[,=]$/.test(before.trimEnd()))
  const bracketed = bareStart && !PLAIN_TERM.test(piece) ? `(${piece})` : piece
  return pasteAt(text, start, end, 'body', bracketed)
}
