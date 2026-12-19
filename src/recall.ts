import { computed, ref, type Ref } from 'vue'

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

  const openSearch = () => {
    search.value = { query: '', skip: 0 }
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
