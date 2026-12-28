import { onScopeDispose, ref, watch, type Ref } from 'vue'
import type { Vars } from './engine.ts'
import type { Angle } from './degrees.ts'
import { isEditOf, preview, type Preview } from './preview.ts'

/** Typing pauses this long before the result is worked out, so a fast typist is not computed per key. */
export const PREVIEW_DELAY_MS = 200

/** What a preview reads its input against: the scope, whether a preview is wanted, and the angle unit. */
export interface PreviewContext {
  readonly scope: () => Vars
  readonly wanted: () => boolean
  readonly angle: () => Angle
}

/**
 * The result of the input, shown once typing pauses. A change to the text keeps the shown result until
 * the next one is ready, so the line does not jump; an input with none keeps the old one only when it is
 * an edit of the text that one was made from. A change to the scope (variables and ans), or to whether a
 * preview is wanted, clears it at once: it may be stale.
 */
export function usePreview(input: Ref<string>, { scope, wanted, angle }: PreviewContext) {
  const shown = ref<Preview | null>(null)
  // the text the shown preview was made from
  let shownFrom = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  // bumped whenever a result is no longer wanted; a computation that settles under an older one is dropped
  let generation = 0

  function cancel() {
    clearTimeout(timer)
    timer = undefined
    generation++
  }

  function schedule() {
    cancel()
    if (!wanted() || !input.value.trim()) {
      shown.value = null
      return
    }
    timer = setTimeout(() => {
      timer = undefined
      const text = input.value
      const current = generation
      // a rejected preview counts as no preview
      preview(text, scope(), angle()).then(
        (next) => showResult(current, text, next),
        () => showResult(current, text, null),
      )
    }, PREVIEW_DELAY_MS)
  }

  function showResult(current: number, text: string, next: Preview | null) {
    if (current !== generation) return
    if (next) {
      shown.value = next
      shownFrom = text
    } else if (!isEditOf(shownFrom, text)) {
      shown.value = null
    }
  }

  // sync: an emptied input must clear before the next key, not after a render
  watch(input, schedule, { flush: 'sync' })
  // the scope and the angle are read here so their reactive reads (variables, ans, the setting) re-run this watch
  watch(
    () => [wanted(), scope(), angle()] as const,
    () => {
      shown.value = null
      schedule()
    },
    { flush: 'sync' },
  )
  onScopeDispose(cancel)

  return { shown }
}
