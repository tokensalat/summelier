import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextTick, ref } from 'vue'
import { watchSelectedInView } from '../src/selected.ts'

function fakeRow() {
  const scrolls: ScrollIntoViewOptions[] = []
  return {
    scrolls,
    scrollIntoView(options: ScrollIntoViewOptions) {
      scrolls.push(options)
    },
  }
}

function fakeList() {
  const selectors: string[] = []
  return {
    selectors,
    selected: null as ReturnType<typeof fakeRow> | null,
    querySelector(selector: string) {
      selectors.push(selector)
      return this.selected
    },
  }
}

test('scrolls the selected row into view with block nearest when the source changes', async () => {
  const list = fakeList()
  const row = fakeRow()
  list.selected = row
  const source = ref(0)
  watchSelectedInView(ref(list), () => source.value)

  source.value = 1
  await nextTick()

  assert.deepEqual(row.scrolls, [{ block: 'nearest' }])
})

test('does nothing while the list is not mounted and resumes once it is', async () => {
  const list = ref<ReturnType<typeof fakeList> | null>(null)
  const row = fakeRow()
  const source = ref(0)
  watchSelectedInView(list, () => source.value)

  source.value = 1
  await nextTick()
  assert.deepEqual(row.scrolls, [])

  const mounted = fakeList()
  mounted.selected = row
  list.value = mounted
  source.value = 2
  await nextTick()
  assert.deepEqual(row.scrolls, [{ block: 'nearest' }])
})

test('does nothing when no row is selected and resumes once one is', async () => {
  const list = fakeList()
  const row = fakeRow()
  const source = ref(0)
  watchSelectedInView(ref(list), () => source.value)

  source.value = 1
  await nextTick()
  assert.deepEqual(row.scrolls, [])

  list.selected = row
  source.value = 2
  await nextTick()
  assert.deepEqual(row.scrolls, [{ block: 'nearest' }])
})

test('looks up the selected row by its aria-selected attribute', async () => {
  const list = fakeList()
  list.selected = fakeRow()
  const source = ref(0)
  watchSelectedInView(ref(list), () => source.value)

  source.value = 1
  await nextTick()

  assert.deepEqual(list.selectors, ['[aria-selected="true"]'])
})

test('does not scroll when the source keeps the same value', async () => {
  const list = fakeList()
  const row = fakeRow()
  list.selected = row
  const source = ref(0)
  watchSelectedInView(ref(list), () => source.value)

  source.value = 0
  await nextTick()

  assert.deepEqual(row.scrolls, [])
})
