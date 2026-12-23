import { watch, type Ref, type WatchSource } from 'vue'

interface SelectableRow {
  scrollIntoView(options: ScrollIntoViewOptions): void
}

interface SelectableList {
  querySelector(selectors: string): SelectableRow | null
}

// the list is capped on short screens, so the selected match is scrolled into its box as it opens or moves
export function watchSelectedInView(list: Ref<SelectableList | null>, source: WatchSource): void {
  watch(
    source,
    () => list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }),
    { flush: 'post' },
  )
}
