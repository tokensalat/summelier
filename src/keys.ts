import { onFirstLine, onLastLine } from './recall.ts'

/** The parts of a keyboard event the key decisions depend on. */
export interface KeyPress {
  key: string
  shiftKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  isComposing: boolean
}

/** The input text and its selection, as the textarea reports them. */
export interface EditorState {
  text: string
  start: number
  end: number
}

export type EditorAction = { type: 'none' } | { type: 'submit' } | { type: 'step'; dir: 1 | -1 }

export type FinderAction =
  { type: 'none' } | { type: 'moveSearch'; dir: 1 | -1 } | { type: 'accept' } | { type: 'close' }

const NONE = { type: 'none' } as const

const plainPress = (press: KeyPress) =>
  !(press.shiftKey || press.ctrlKey || press.altKey || press.metaKey)

/** Enter submits, Shift+Enter is a newline, Up/Down browse history at the edges of the input. */
export function editorKeyAction(press: KeyPress, editor: EditorState): EditorAction {
  if (press.isComposing) return NONE
  if (press.key === 'Enter') return plainPress(press) ? { type: 'submit' } : NONE
  if (!plainPress(press)) return NONE
  if (press.key === 'ArrowUp' && onFirstLine(editor.text, editor.start)) {
    return { type: 'step', dir: 1 }
  }
  if (press.key === 'ArrowDown' && onLastLine(editor.text, editor.end)) {
    return { type: 'step', dir: -1 }
  }
  return NONE
}

/** Up and Ctrl+R go to older matches, Down to newer; Enter accepts, Escape closes. */
export function finderKeyAction(press: KeyPress): FinderAction {
  if (press.isComposing) return NONE
  if ((press.ctrlKey && press.key === 'r') || press.key === 'ArrowUp') {
    return { type: 'moveSearch', dir: 1 }
  }
  if (press.key === 'ArrowDown') return { type: 'moveSearch', dir: -1 }
  if (press.key === 'Enter') return { type: 'accept' }
  if (press.key === 'Escape') return { type: 'close' }
  return NONE
}

export type CompletionAction =
  { type: 'none' } | { type: 'move'; dir: 1 | -1 } | { type: 'accept' } | { type: 'dismiss' }

/**
 * While name suggestions show: arrows move the choice, Tab accepts (the first when none is chosen),
 * Enter accepts only a chosen one, Escape dismisses. Everything else keeps its usual meaning.
 */
export function completionKeyAction(press: KeyPress, hasChoice: boolean): CompletionAction {
  if (press.isComposing) return NONE
  if (press.key === 'Escape') return { type: 'dismiss' }
  if (press.key === 'Tab') return plainPress(press) ? { type: 'accept' } : NONE
  if (press.key === 'Enter') return hasChoice && plainPress(press) ? { type: 'accept' } : NONE
  if (!plainPress(press)) return NONE
  if (press.key === 'ArrowDown' || press.key === 'ArrowRight') return { type: 'move', dir: 1 }
  if (press.key === 'ArrowUp' || press.key === 'ArrowLeft') return { type: 'move', dir: -1 }
  return NONE
}

/** The newest `visible` matches from `skip` back, newest at the bottom, each with its index. */
export function finderRows<T>(
  hits: readonly T[],
  skip: number,
  visible: number,
): (T & { i: number })[] {
  const from = Math.max(0, skip - (visible - 1))
  return hits
    .slice(from, from + visible)
    .map((hit, k) => ({ ...hit, i: from + k }))
    .reverse()
}
