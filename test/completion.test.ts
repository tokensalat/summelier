import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluate } from '../src/math.ts'
import { unitNameOf } from '../src/math.ts'
import {
  MATH_FUNCTIONS,
  UNITS,
  acceptCompletion,
  candidatesFor,
  completionsFor,
  identifierAt,
  labelOf,
  poolFor,
  type Completion,
  type Identifier,
} from '../src/completion.ts'

const fn = (name: string): Completion => ({ name, kind: 'function' })
const variable = (name: string): Completion => ({ name, kind: 'variable' })
const unit = (name: string): Completion => ({ name, kind: 'unit' })
const named = (...names: string[]) => names.map(fn)
const typed = (word: string, afterNumber = false): Identifier => ({
  start: 0,
  end: word.length,
  word,
  afterNumber,
})

test('the name ending at the caret is the identifier to complete', () => {
  assert.deepEqual(identifierAt('1 + sq', 6), { start: 4, end: 6, word: 'sq', afterNumber: false })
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

test('a unit after a number and a space is completed and marked as after a number', () => {
  assert.deepEqual(identifierAt('5 cm', 4), { start: 2, end: 4, word: 'cm', afterNumber: true })
})

test('a name after an operator is not marked as after a number', () => {
  assert.equal(identifierAt('2*sq', 4)?.afterNumber, false)
})

test('a name after a dot is part of a number, so it is not completed', () => {
  assert.equal(identifierAt('1.e', 3), undefined)
})

test('digits and underscores continue a name', () => {
  assert.deepEqual(identifierAt('my_x2', 5), {
    start: 0,
    end: 5,
    word: 'my_x2',
    afterNumber: false,
  })
})

test('an empty input has no identifier to complete', () => {
  assert.equal(identifierAt('', 0), undefined)
})

test('nothing is suggested for fewer than two letters', () => {
  assert.deepEqual(completionsFor(typed('s'), named('sin', 'sqrt')), [])
})

test('suggestions are the prefix matches, in candidate order', () => {
  assert.deepEqual(
    completionsFor(typed('si'), named('sinh', 'asin', 'sin')).map((c) => c.name),
    ['sinh', 'sin'],
  )
})

test('an exact match of what is typed comes first', () => {
  assert.deepEqual(
    completionsFor(typed('sin'), named('sinh', 'sin')).map((c) => c.name),
    ['sin', 'sinh'],
  )
})

test('matching is by prefix only, with no fuzzy matches', () => {
  assert.deepEqual(completionsFor(typed('sn'), named('sin')), [])
})

test('matching is case-sensitive, as math.js names are', () => {
  assert.deepEqual(completionsFor(typed('SI'), named('sin')), [])
})

test('at most five suggestions are shown', () => {
  const six = named('ab1', 'ab2', 'ab3', 'ab4', 'ab5', 'ab6')
  assert.equal(completionsFor(typed('ab'), six).length, 5)
})

test('a single match equal to what is typed is not shown', () => {
  assert.deepEqual(completionsFor(typed('pi'), named('pi')), [])
})

test('an exact match is shown when a longer name matches too', () => {
  assert.deepEqual(
    completionsFor(typed('sin'), named('sin', 'sinh')).map((c) => c.name),
    ['sin', 'sinh'],
  )
})

test('after a number and a space, units rank before functions', () => {
  assert.deepEqual(
    completionsFor(typed('min', true), [fn('min'), unit('min')]).map((c) => c.kind),
    ['unit', 'function'],
  )
})

test('without a number before, functions rank before units', () => {
  assert.deepEqual(
    completionsFor(typed('min'), candidatesFor({}, false)).map((c) => c.kind),
    ['function', 'unit'],
  )
})

test('5 mi completes to the unit mi, not to the function min', () => {
  const [first] = completionsFor(typed('mi', true), candidatesFor({}, false))
  assert.deepEqual(first, unit('mi'))
})

test('5 deg completes to the unit deg, not to degC or degF', () => {
  const [first] = completionsFor(typed('deg', true), candidatesFor({}, false))
  assert.deepEqual(first, unit('deg'))
})

test('user names come first, then ans, functions, pi and units', () => {
  const all = candidatesFor({ x: '2', f: 'f(x) = x^2' }, true)
  assert.deepEqual(all.slice(0, 3), [variable('x'), fn('f'), { name: 'ans', kind: 'ans' }])
  const lastFunction = all.findLastIndex((c) => c.kind === 'function')
  const pi = all.findIndex((c) => c.name === 'pi')
  const firstUnit = all.findIndex((c) => c.kind === 'unit')
  assert.ok(lastFunction < pi && pi < firstUnit, 'functions, then pi, then units')
})

test('the unit min is offered alongside the function min', () => {
  const kinds = candidatesFor({}, false)
    .filter((c) => c.name === 'min')
    .map((c) => c.kind)
  assert.deepEqual(kinds, ['function', 'unit'])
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

test('every suggested unit names a unit', () => {
  for (const name of UNITS) assert.notEqual(unitNameOf(name), undefined, name)
})

test('a single-letter unit is suggested with @, and not as a bare letter', () => {
  assert.ok(UNITS.includes('@m'))
  assert.ok(UNITS.includes('cm'))
  assert.equal(UNITS.includes('m'), false)
})

test('a name with @ after it is completed from the single-letter units', () => {
  assert.deepEqual(identifierAt('10 @', 4), { start: 3, end: 4, word: '@', afterNumber: true })
  assert.deepEqual(identifierAt('10 @h', 5), { start: 3, end: 5, word: '@h', afterNumber: true })
})

test('@ alone offers the single-letter units, each written with @', () => {
  const offered = completionsFor(
    typed('@'),
    candidatesFor({}, false).filter((c) => c.kind === 'unit'),
  )
  assert.ok(offered.length > 0)
  assert.ok(
    offered.every((c) => c.name.startsWith('@')),
    JSON.stringify(offered),
  )
})

test('@h completes to @h, and a complete @h offers nothing more', () => {
  assert.deepEqual(completionsFor(typed('@h'), [unit('@h'), unit('@hz')]), [
    unit('@h'),
    unit('@hz'),
  ])
  assert.deepEqual(completionsFor(typed('@h'), [unit('@h')]), [])
})

test('a bare letter is never offered as a unit', () => {
  const offered = candidatesFor({}, false).filter((c) => c.kind === 'unit')
  assert.equal(
    offered.some((c) => c.name === 'm'),
    false,
  )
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
  assert.deepEqual(acceptCompletion('5 c', { start: 2, end: 3 }, unit('cm')), {
    text: '5 cm',
    caret: 4,
  })
})

test('a number on the line above does not put the name after a number', () => {
  assert.equal(identifierAt('5\ncm', 4)?.afterNumber, false)
})

test('a user name hides the unit of the same name', () => {
  const cms = candidatesFor({ cm: '3' }, false).filter((c) => c.name === 'cm')
  assert.deepEqual(cms, [variable('cm')])
})

test('the Graph tab offers no units, the calculator does', () => {
  assert.equal(
    poolFor({}, false, 'graph').some((c) => c.kind === 'unit'),
    false,
  )
  assert.equal(
    poolFor({}, false, 'calc').some((c) => c.kind === 'unit'),
    true,
  )
})

test('a function label shows its brackets, a value label does not', () => {
  assert.equal(labelOf(fn('sin')), 'sin()')
  assert.equal(labelOf(variable('cm')), 'cm')
})

test('the CAS commands complete as functions on the calc pool, not on the graph', () => {
  const calc = poolFor({}, false, 'calc')
  for (const name of ['diff', 'integrate', 'limit', 'solve', 'factor', 'expand', 'simplify']) {
    assert.ok(
      calc.some((c) => c.name === name && c.kind === 'function'),
      name,
    )
    assert.ok(!poolFor({}, false, 'graph').some((c) => c.name === name), name)
  }
})

test('a variable named like a command still completes on the Graph tab', () => {
  assert.ok(poolFor({ limit: '2' }, false, 'graph').some((c) => c.name === 'limit'))
})

test('a unit may follow a digit at once: 3@ offers the units with @', () => {
  const typed = identifierAt('3@', 2)
  assert.equal(typed?.word, '@')
  assert.ok(completionsFor(typed!, poolFor({}, false, 'calc')).some((c) => c.name === '@m'))
})
