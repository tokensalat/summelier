import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseChangelog } from '../src/changelog.ts'

test('each ## heading starts an entry whose - lines are its items', () => {
  const raw = '## First (#2)\n- one\n- two\n\n## Second (#1)\n- three\n'
  assert.deepEqual(parseChangelog(raw), [
    { title: 'First', pr: 2, items: ['one', 'two'] },
    { title: 'Second', pr: 1, items: ['three'] },
  ])
})

test('a heading without a trailing (#N) keeps its full title and has no pr', () => {
  const entries = parseChangelog('## Plain title\n- one\n')
  assert.deepEqual(entries, [{ title: 'Plain title', items: ['one'] }])
  assert.equal('pr' in entries[0], false)
})

test('a (#N) that is not at the end of the heading stays in the title', () => {
  assert.deepEqual(parseChangelog('## Fix (#3) thing\n- one\n'), [
    { title: 'Fix (#3) thing', items: ['one'] },
  ])
})

test('a multi-digit PR number is parsed in full', () => {
  assert.deepEqual(parseChangelog('## Big change (#123)\n- one\n'), [
    { title: 'Big change', pr: 123, items: ['one'] },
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
  assert.deepEqual(parseChangelog('## Title (#4)\r\n- one\r\n- two\r\n'), [
    { title: 'Title', pr: 4, items: ['one', 'two'] },
  ])
})

test('other lines are ignored and an entry without a title is dropped', () => {
  const raw = '# Changelog\n## \n- lost\n## Kept\nplain text\n- item\n'
  assert.deepEqual(parseChangelog(raw), [{ title: 'Kept', items: ['item'] }])
})
