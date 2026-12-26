import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import type { Vars } from '../src/engine.ts'
import {
  acceptCompletion,
  candidatesFor,
  completionsFor,
  identifierAt,
  MAX_SHOWN,
  type Completion,
} from '../src/completion.ts'

// one fixed seed, so every run generates the same prefixes
const SEED = propertySeed(20270102)
const RUNS = propertyRuns(150)
const VARS: Vars = { a: '3', b: '1/2', f: 'f(x) = x^2', total: 'a + b' }
const CANDIDATES = candidatesFor(VARS, true)

// a prefix of a candidate's name, as a user types it from its first letters on
const typedPrefix = fc.tuple(fc.constantFrom(...CANDIDATES), fc.nat()).map(([candidate, extra]) => {
  const longest = candidate.name.length
  const length = 2 + (extra % Math.max(1, longest - 1))
  return { candidate, prefix: candidate.name.slice(0, Math.min(length, longest)) }
})

test('a suggestion starts with the typed word, and at most five are shown, exact match first', () => {
  fc.assert(
    fc.property(typedPrefix, ({ prefix }) => {
      const identifier = identifierAt(prefix, prefix.length)
      fc.pre(identifier !== undefined)
      const suggestions = completionsFor(identifier, CANDIDATES)
      assert.ok(suggestions.length <= MAX_SHOWN, prefix)
      assert.ok(
        suggestions.every((c) => c.name.startsWith(identifier.word)),
        prefix,
      )
      const firstExact = suggestions.findIndex((c) => c.name === identifier.word)
      if (firstExact > 0) assert.fail(`exact match not first for ${prefix}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('accepting a suggestion puts its name at the caret and keeps the text after the word', () => {
  fc.assert(
    fc.property(typedPrefix, fc.constantFrom(' + 1', '', ')'), ({ prefix }, after) => {
      const identifier = identifierAt(prefix, prefix.length)
      fc.pre(identifier !== undefined)
      const suggestions = completionsFor(identifier, CANDIDATES)
      fc.pre(suggestions.length > 0)
      const chosen: Completion = suggestions[0]
      const text = prefix + after
      const edit = acceptCompletion(text, { start: identifier.start, end: identifier.end }, chosen)
      const isCall = chosen.kind === 'function'
      const before = text.slice(0, identifier.start)
      assert.ok(edit.text.startsWith(before + chosen.name), `${text} -> ${edit.text}`)
      assert.equal(edit.caret, before.length + chosen.name.length + (isCall ? 1 : 0), text)
      assert.ok(edit.text.endsWith(after), `${text} -> ${edit.text}`)
      if (isCall) assert.equal(edit.text[edit.caret - 1], '(', text)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
