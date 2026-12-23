import { computed, ref, watch, type Ref } from 'vue'
import { acceptCompletion, completionsFor, identifierAt, type Completion } from './completion.ts'
import { completionKeyAction, type KeyPress } from './keys.ts'
import type { TextEdit } from './recall.ts'

/** Whether a key was taken, and the text edit an accept made (the field is written by the caller). */
export interface CompletionKeyResult {
  readonly handled: boolean
  readonly edit?: TextEdit
}

/**
 * Name suggestions for the input: the name at the caret, the chips it shows, and the choice among them.
 * The caller reports the caret and focus, and writes an accepted edit into the field it renders.
 * `pool` lists the candidates; `blocked` is true while another mode holds the keys.
 */
export function useCompletion(
  input: Ref<string>,
  pool: () => readonly Completion[],
  blocked: () => boolean,
) {
  const caret = ref({ start: 0, end: 0 })
  const focused = ref(false)
  // set by Esc, a recall or an accept; the next change of the text clears it
  const quiet = ref(false)
  const chosen = ref<number | null>(null)

  // sync: a recall or accept sets the text and then `quiet`, so this must run first
  watch(
    input,
    () => {
      quiet.value = false
    },
    { flush: 'sync' },
  )

  const typed = computed(() => {
    const { start, end } = caret.value
    if (!focused.value || quiet.value || start !== end || blocked()) return undefined
    return identifierAt(input.value, start)
  })
  const shown = computed<readonly Completion[]>(() => {
    const span = typed.value
    return span ? completionsFor(span, pool()) : []
  })

  // a new name starts with no choice, so Enter submits again until Up or Down picks one
  watch(
    () => typed.value && `${typed.value.start}:${typed.value.word}`,
    () => {
      chosen.value = null
    },
  )

  function trackSelection(start: number, end: number) {
    caret.value = { start, end }
  }

  function setFocused(on: boolean) {
    focused.value = on
  }

  function markRecalled() {
    quiet.value = true
  }

  function dismiss() {
    quiet.value = true
    chosen.value = null
  }

  // from no choice, Down picks the first chip and Up the last; the ends stop, they do not wrap
  function move(dir: 1 | -1) {
    const last = shown.value.length - 1
    const from = chosen.value ?? (dir === 1 ? -1 : last + 1)
    chosen.value = Math.min(Math.max(from + dir, 0), last)
  }

  /** Inserts the chip at `index` (default: the chosen one, else the first) and closes the list. */
  function accept(index: number = chosen.value ?? 0): TextEdit | undefined {
    const span = typed.value
    const picked = shown.value[index]
    if (!span || !picked) return undefined
    const edit = acceptCompletion(input.value, span, picked)
    input.value = edit.text
    // after the text is set, so the list closes until the next change
    quiet.value = true
    chosen.value = null
    return edit
  }

  /** Takes a key while chips show: arrows choose, Tab accepts, Enter accepts a chosen chip, Esc closes. */
  function handleKey(press: KeyPress): CompletionKeyResult {
    if (shown.value.length === 0) return { handled: false }
    const action = completionKeyAction(press, chosen.value !== null)
    switch (action.type) {
      case 'none':
        return { handled: false }
      case 'move':
        move(action.dir)
        return { handled: true }
      case 'dismiss':
        dismiss()
        return { handled: true }
      case 'accept':
        return { handled: true, edit: accept() }
    }
  }

  return { shown, chosen, trackSelection, setFocused, markRecalled, accept, handleKey }
}
