import { onScopeDispose, ref, watch, type Ref } from 'vue'
import type { Vars } from './engine.ts'
import { preview, type Preview } from './preview.ts'

/** Typing pauses this long before the result is worked out, so a fast typist is not computed per key. */
export const PREVIEW_DELAY_MS = 200

/**
 * The result of the input, shown once typing pauses. Any change to the text, or to whether a preview
 * is wanted, clears it at once, so a result never sits beside text it was not made from.
 * `scope` is read when the pause ends, so the variables are the ones current then.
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
  watch(
    () => [input.value, wanted()] as const,
    ([text, on]) => {
      cancel()
      if (!on || !text.trim()) return
      timer = setTimeout(() => {
        timer = undefined
        shown.value = preview(text, scope())
      }, PREVIEW_DELAY_MS)
    },
    { flush: 'sync' },
  )
  onScopeDispose(cancel)

  return { shown }
}
