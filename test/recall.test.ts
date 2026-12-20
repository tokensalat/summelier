import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ref } from 'vue'
import { matching, onFirstLine, onLastLine, recent, useRecall } from '../src/recall.ts'

const r = (...inputs: string[]) => inputs.map((input) => ({ input, kind: 'expr' }))

test('recent lists each input once, newest first', () => {
  assert.deepEqual(recent(r('a', 'b', 'a', 'c')), r('c', 'a', 'b'))
  const kinds = recent([
    { input: 'a', kind: 'error' },
    { input: 'a', kind: 'expr' },
  ])
  assert.deepEqual(kinds, [{ input: 'a', kind: 'expr' }]) // the latest use decides the kind
})

test('matching is a case-insensitive substring search', () => {
  assert.deepEqual(matching(r('x = 1', 'SIN(x)', 'y'), 'x'), r('x = 1', 'SIN(x)'))
  assert.deepEqual(matching(r('sin(x)'), 'SIN'), r('sin(x)'))
  assert.deepEqual(matching(r('SIN(x)'), 'sin'), r('SIN(x)'))
})

test('up/down browse the past and bring back the draft', () => {
  const text = ref('draft')
  const { step } = useRecall(() => r('1+1', '2+2', '3+3'), text)
  assert.equal(step(-1), false) // nothing newer than the draft
  assert.ok(step(1))
  assert.equal(text.value, '3+3')
  step(1)
  step(1)
  assert.equal(text.value, '1+1')
  assert.equal(step(1), false) // oldest reached
  step(-1)
  step(-1)
  step(-1)
  assert.equal(text.value, 'draft')
})

test('browsing with no history changes nothing', () => {
  const text = ref('abc')
  assert.equal(useRecall(() => [], text).step(1), false)
  assert.equal(text.value, 'abc')
})

test('reset makes the next browse start from the newest again', () => {
  const text = ref('')
  const { step, reset } = useRecall(() => r('a', 'b'), text)
  step(1)
  step(1)
  assert.equal(text.value, 'a')
  reset()
  step(1)
  assert.equal(text.value, 'b')
})

test('search finds matches, steps to older ones and accepts', () => {
  const text = ref('')
  const rc = useRecall(() => r('x = 1', 'y = 2', 'x = 3'), text)
  rc.openSearch()
  rc.search.value!.query = 'x'
  assert.equal(rc.hit.value?.input, 'x = 3')
  rc.moveSearch(1)
  assert.equal(rc.hit.value?.input, 'x = 1')
  rc.moveSearch(1) // clamped at the oldest match
  assert.equal(rc.hit.value?.input, 'x = 1')
  rc.moveSearch(-1)
  assert.equal(rc.hit.value?.input, 'x = 3')
  rc.moveSearch(-1) // clamped at the newest match
  assert.equal(rc.search.value!.skip, 0)
  assert.equal(rc.hit.value?.input, 'x = 3')
  rc.acceptSearch()
  assert.equal(text.value, 'x = 3')
  assert.equal(rc.search.value, null)

  rc.openSearch()
  rc.search.value!.query = 'y'
  rc.acceptSearch(0) // pick by index, as a click does
  assert.equal(text.value, 'y = 2')
})

test('search with no match leaves the text alone on accept', () => {
  const text = ref('keep')
  const rc = useRecall(() => r('a'), text)
  rc.openSearch()
  rc.search.value!.query = 'zzz'
  assert.equal(rc.hit.value, undefined)
  rc.acceptSearch()
  assert.equal(text.value, 'keep')
  rc.moveSearch(1) // closed: ignored
  assert.equal(rc.search.value, null)
})

test('Up/Down only browse from the first/last line of a multi-line input', () => {
  const t = 'ab\ncd\nef'
  assert.ok(onFirstLine(t, 0) && onFirstLine(t, 2)) // before the first newline
  assert.ok(!onFirstLine(t, 3) && !onFirstLine(t, 9))
  assert.ok(onLastLine(t, 9) && onLastLine(t, 6))
  assert.ok(!onLastLine(t, 5) && !onLastLine(t, 0))
  assert.ok(onFirstLine('', 0) && onLastLine('', 0)) // single line: both
})
