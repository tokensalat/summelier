import { onScopeDispose, ref, watch, type Ref } from 'vue'
import type { Vars } from './engine.ts'
import { isEditOf, preview, type Preview } from './preview.ts'

/** Typing pauses this long before the result is worked out, so a fast typist is not computed per key. */
export const PREVIEW_DELAY_MS = 200

/**
 * The result of the input, shown once typing pauses. A change to the text keeps the shown result until
 * the next one is ready, so the line does not jump; an input with none keeps the old one only when it is
 * an edit of the text that one was made from. A change to the scope (variables and ans), or to whether a
 * preview is wanted, clears it at once: it may be stale.
 */
export function usePreview(input: Ref<string>, scope: () => Vars, wanted: () => boolean) {
  const shown = ref<Preview | null>(null)
  // the text the shown preview was made from
  let shownFrom = ''
  let timer: ReturnType<typeof setTimeout> | undefined

  function cancel() {
    clearTimeout(timer)
    timer = undefined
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
      const next = preview(text, scope())
      if (next) {
        shown.value = next
        shownFrom = text
      } else if (!isEditOf(shownFrom, text)) {
        shown.value = null
      }
    }, PREVIEW_DELAY_MS)
  }

  // sync: an emptied input must clear before the next key, not after a render
  watch(input, schedule, { flush: 'sync' })
  // the scope is read here so its reactive reads (variables, ans) re-run this watch when they change
  watch(
    () => [wanted(), scope()] as const,
    () => {
      shown.value = null
      schedule()
    },
    { flush: 'sync' },
  )
  onScopeDispose(cancel)

  return { shown }
}
