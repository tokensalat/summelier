import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseChangelog } from '../src/changelog.ts'

test('each ## heading starts an entry whose - lines are its items', () => {
  const raw = '## First (#2)\n- one\n- two\n\n## Second (#1)\n- three\n'
  assert.deepEqual(parseChangelog(raw), [
    { title: 'First (#2)', items: ['one', 'two'] },
    { title: 'Second (#1)', items: ['three'] },
  ])
})

test('empty input gives no entries', () => {
  assert.deepEqual(parseChangelog(''), [])
})

test('items before any heading are ignored', () => {
  assert.deepEqual(parseChangelog('- orphan\n## Title\n- kept\n'), [
    { title: 'Title', items: ['kept'] },
  ])
})

test('CRLF line endings parse the same as LF', () => {
  assert.deepEqual(parseChangelog('## Title\r\n- one\r\n- two\r\n'), [
    { title: 'Title', items: ['one', 'two'] },
  ])
})

test('other lines are ignored and an entry without a title is dropped', () => {
  const raw = '# Changelog\n## \n- lost\n## Kept\nplain text\n- item\n'
  assert.deepEqual(parseChangelog(raw), [{ title: 'Kept', items: ['item'] }])
})
