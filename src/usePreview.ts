import { onScopeDispose, ref, watch, type Ref } from 'vue'
import type { Vars } from './engine.ts'
import { preview, type Preview } from './preview.ts'

/** Typing pauses this long before the result is worked out, so a fast typist is not computed per key. */
export const PREVIEW_DELAY_MS = 200

/**
 * The result of the input, shown once typing pauses. Any change to the text, to whether a preview
 * is wanted, or to the scope (variables and ans) clears it at once, so a result never sits beside
 * text or values it was not made from.
 */
export function usePreview(input: Ref<string>, scope: () => Vars, wanted: () => boolean) {
  const shown = ref<Preview | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined

  function cancel() {
    clearTimeout(timer)
    timer = undefined
    shown.value = null
  }

  // sync: the clear must happen before the next key, not after a render
  // the scope is read here so its reactive reads (variables, ans) re-run this watch when they change
  watch(
    () => [input.value, wanted(), scope()] as const,
    ([text, on, current]) => {
      cancel()
      if (!on || !text.trim()) return
      timer = setTimeout(() => {
        timer = undefined
        shown.value = preview(text, current)
      }, PREVIEW_DELAY_MS)
    },
    { flush: 'sync' },
  )
  onScopeDispose(cancel)

  return { shown }
}
