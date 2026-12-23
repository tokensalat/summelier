import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluate, Unit } from 'mathjs'
import {
  MATH_FUNCTIONS,
  UNITS,
  acceptCompletion,
  candidatesFor,
  completionsFor,
  identifierAt,
  type Completion,
} from '../src/completion.ts'

const fn = (name: string): Completion => ({ name, kind: 'function' })
const variable = (name: string): Completion => ({ name, kind: 'variable' })
const named = (...names: string[]) => names.map(fn)

test('the name ending at the caret is the identifier to complete', () => {
  assert.deepEqual(identifierAt('1 + sq', 6), { start: 4, end: 6, word: 'sq' })
})

test('a caret inside a name has no identifier to complete', () => {
  assert.equal(identifierAt('sqrt', 2), undefined)
})

test('a caret after a bracket has no identifier to complete', () => {
  assert.equal(identifierAt('sin(', 4), undefined)
})

test('a name right after a digit is part of a number, so it is not completed', () => {
  assert.equal(identifierAt('2cm', 3), undefined)
})

test('a unit after a space is completed', () => {
  assert.deepEqual(identifierAt('5 cm', 4), { start: 2, end: 4, word: 'cm' })
})

test('a name after a dot is part of a number, so it is not completed', () => {
  assert.equal(identifierAt('1.e', 3), undefined)
})

test('digits and underscores continue a name', () => {
  assert.deepEqual(identifierAt('my_x2', 5), { start: 0, end: 5, word: 'my_x2' })
})

test('an empty input has no identifier to complete', () => {
  assert.equal(identifierAt('', 0), undefined)
})

test('nothing is suggested for fewer than two letters', () => {
  assert.deepEqual(completionsFor('s', named('sin', 'sqrt')), [])
})

test('suggestions are the prefix matches, in candidate order', () => {
  assert.deepEqual(
    completionsFor('si', named('sinh', 'asin', 'sin')).map((c) => c.name),
    ['sinh', 'sin'],
  )
})

test('matching is by prefix only, with no fuzzy matches', () => {
  assert.deepEqual(completionsFor('sn', named('sin')), [])
})

test('matching is case-sensitive, as math.js names are', () => {
  assert.deepEqual(completionsFor('SI', named('sin')), [])
})

test('at most five suggestions are shown', () => {
  const six = named('ab1', 'ab2', 'ab3', 'ab4', 'ab5', 'ab6')
  assert.equal(completionsFor('ab', six).length, 5)
})

test('a single match equal to what is typed is not shown', () => {
  assert.deepEqual(completionsFor('pi', named('pi')), [])
})

test('an exact match is shown when a longer name matches too', () => {
  assert.deepEqual(
    completionsFor('sin', named('sin', 'sinh')).map((c) => c.name),
    ['sin', 'sinh'],
  )
})

test('user names come first, then ans, functions, pi and units', () => {
  const all = candidatesFor({ x: '2', f: 'f(x) = x^2' }, true)
  assert.deepEqual(all.slice(0, 3), [variable('x'), fn('f'), { name: 'ans', kind: 'ans' }])
  const lastFunction = all.findLastIndex((c) => c.kind === 'function')
  const pi = all.findIndex((c) => c.name === 'pi')
  const firstUnit = all.findIndex((c) => c.kind === 'unit')
  assert.ok(lastFunction < pi && pi < firstUnit, 'functions, then pi, then units')
})

test('ans is not suggested when no result is usable', () => {
  assert.equal(
    candidatesFor({}, false).some((c) => c.name === 'ans'),
    false,
  )
})

test('a user function completes as a function, a value as a variable', () => {
  const all = candidatesFor({ f: 'f(x) = x^2', a: '3' }, false)
  assert.deepEqual(all.slice(0, 2), [fn('f'), variable('a')])
})

test('a user name that is also a math.js function is listed once, as the user name', () => {
  const sins = candidatesFor({ sin: '3' }, false).filter((c) => c.name === 'sin')
  assert.deepEqual(sins, [variable('sin')])
})

test('every suggested function is a function in math.js', () => {
  for (const name of MATH_FUNCTIONS) assert.equal(typeof evaluate(name), 'function', name)
})

test('pi is a number in math.js', () => {
  assert.equal(typeof evaluate('pi'), 'number')
})

test('every suggested unit is a valueless unit in math.js', () => {
  for (const name of UNITS) assert.equal(Unit.isValuelessUnit(name), true, name)
})

test('a function inserts its name and an opening bracket, with the caret after the bracket', () => {
  assert.deepEqual(acceptCompletion('1 + sq', { start: 4, end: 6 }, fn('sqrt')), {
    text: '1 + sqrt(',
    caret: 9,
  })
})

test('a function does not double a bracket that already follows', () => {
  assert.deepEqual(acceptCompletion('si(2)', { start: 0, end: 2 }, fn('sin')), {
    text: 'sin(2)',
    caret: 4,
  })
})

test('text after the name stays after it', () => {
  assert.deepEqual(acceptCompletion('si + 1', { start: 0, end: 2 }, fn('sin')), {
    text: 'sin( + 1',
    caret: 4,
  })
})

test('a variable inserts only its name', () => {
  assert.deepEqual(acceptCompletion('a + xy', { start: 4, end: 6 }, variable('xyz')), {
    text: 'a + xyz',
    caret: 7,
  })
})

test('a constant or ans inserts only its name', () => {
  assert.deepEqual(
    acceptCompletion('2*p', { start: 2, end: 3 }, { name: 'pi', kind: 'constant' }),
    {
      text: '2*pi',
      caret: 4,
    },
  )
})

test('a unit inserts its name after a number', () => {
  assert.deepEqual(acceptCompletion('5 c', { start: 2, end: 3 }, { name: 'cm', kind: 'unit' }), {
    text: '5 cm',
    caret: 4,
  })
})
