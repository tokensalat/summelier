import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import {
  calculate,
  commandIn,
  hasEquation,
  isEquationOrSet,
  ownedNames,
  splitStatements,
  type Vars,
} from '../src/engine.ts'
import type { Angle } from '../src/degrees.ts'
import { preview } from '../src/preview.ts'

// one fixed seed, so every run generates the same inputs
const SEED = 20261225
const NO_VARS: Vars = {}

const atom = fc.constantFrom(
  'x',
  'a',
  'b',
  'y',
  '2',
  '2.5',
  '30',
  '1e2',
  'pi',
  'sin(30)',
  'tan(x)',
  'sqrt(4)',
  'abs(-2)',
  '(x+1)',
  'x^2',
  '[1, 2]',
  'map([30], tan)',
  '3 cm',
  '20%',
  'f(x)',
)
const operator = fc.constantFrom('+', '-', '*', '/', '^', ' ', ' of ', ' % ', '%')
const expression = fc
  .tuple(atom, fc.array(fc.tuple(operator, atom), { maxLength: 2 }))
  .map(([first, rest]) => [first, ...rest.flat()].join(''))
const variable = fc.constantFrom('x', 'a', 'b', 'y')
const setValue = fc.constantFrom('2', '-2', '0', '4')

const statement = fc.oneof(
  expression,
  fc.tuple(expression, expression).map(([left, right]) => `${left} = ${right}`),
  fc.tuple(variable, expression).map(([name, body]) => `${name} = ${body}`),
  fc.tuple(variable, expression).map(([name, body]) => `f(${name}) = ${body}`),
  fc.tuple(expression, expression).map(([left, right]) => `solve(${left} = ${right}, x)`),
  expression.map((body) => `solve(${body}, x)`),
  expression.map((body) => `diff(${body}, x)`),
  expression.map((body) => `integrate(${body}, x, 0, 1)`),
  expression.map((body) => `limit(${body}, x, 0)`),
  expression.map((body) => `factor(${body})`),
  fc
    .tuple(variable, fc.array(setValue, { minLength: 1, maxLength: 3 }))
    .map(([name, values]) => `${name} in {${values.join(', ')}}`),
)

// one statement, or several separated by ';' as a line of statements is typed
const program = fc
  .array(statement, { minLength: 1, maxLength: 3 })
  .map((statements) => statements.join('; '))

// a comment runs to the end of its line, and holds the marks that must not be read as code
const commentText = fc
  .array(
    fc.constantFrom(
      'a',
      ' ',
      '=',
      '==',
      ';',
      '"',
      "'",
      '(',
      ')',
      '[',
      ']',
      '{',
      '}',
      '%',
      ' of ',
      'in {',
      'solve(',
      '2',
      ',',
      '#',
      'x = 2',
      '+',
    ),
    { maxLength: 8 },
  )
  .map((pieces) => pieces.join(''))

const angle = fc.constantFrom<Angle>('rad', 'deg')

/** calculate's whole result, or the error message and hint it throws. */
function outcomeOf(input: string, mode: Angle): object {
  try {
    return calculate(input, NO_VARS, false, mode)
  } catch (error) {
    const { message, hint } = error as Error & { hint?: string }
    return { error: message, hint }
  }
}

test('a comment after the input never changes what calculate returns', () => {
  fc.assert(
    fc.property(program, commentText, angle, (input, comment, mode) => {
      const commented = `${input} #${comment}`
      const expected = outcomeOf(input, mode)
      const actual = outcomeOf(commented, mode)
      assert.deepEqual(actual, expected, `${JSON.stringify(commented)} in ${mode}`)
    }),
    { seed: SEED, numRuns: 300 },
  )
})

test('a comment never makes a statement an equation or a solution set', () => {
  fc.assert(
    fc.property(statement, commentText, (text, comment) => {
      const commented = `${text} #${comment}`
      assert.equal(hasEquation(commented), hasEquation(text), commented)
      assert.equal(isEquationOrSet(commented), isEquationOrSet(text), commented)
    }),
    { seed: SEED, numRuns: 500 },
  )
})

test('an equals sign only inside a comment never makes an equation', () => {
  fc.assert(
    fc.property(expression, commentText, (body, comment) => {
      assert.equal(hasEquation(`${body} #${comment}=${comment}`), hasEquation(body))
    }),
    { seed: SEED, numRuns: 300 },
  )
})

test('an equals sign inside a string literal never makes an equation', () => {
  fc.assert(
    fc.property(expression, fc.constantFrom('a=b', '==', 'x = 2', '=', 'in {2}'), (body, text) => {
      const quoted = `${body} + "${text}"`
      assert.equal(hasEquation(quoted), hasEquation(body), quoted)
      assert.equal(isEquationOrSet(quoted), isEquationOrSet(body), quoted)
    }),
    { seed: SEED, numRuns: 300 },
  )
})

test('a comment never changes the names the input owns', () => {
  fc.assert(
    fc.property(program, commentText, (input, comment) => {
      const owned = (text: string) => {
        const { functions, names } = ownedNames(text, NO_VARS)
        return { functions: [...functions].sort(), names: [...names].sort() }
      }
      assert.deepEqual(owned(`${input} #${comment}`), owned(input), input)
    }),
    { seed: SEED, numRuns: 300 },
  )
})

test('a comment never splits statements or moves a statement boundary', () => {
  fc.assert(
    fc.property(
      fc.array(statement, { minLength: 1, maxLength: 3 }),
      commentText,
      (statements, comment) => {
        const base = splitStatements(statements.join('; '))
        const commented = splitStatements(`${statements.join('; ')} #${comment}`)
        assert.equal(commented.length, base.length, JSON.stringify(commented))
        assert.deepEqual(commented.slice(0, -1), base.slice(0, -1))
        // splitStatements trims each statement, so the last one ends where its trimmed text does
        assert.equal(commented.at(-1), `${base.at(-1)} #${comment}`.trim())
      },
    ),
    { seed: SEED, numRuns: 300 },
  )
})

test('a comment never makes a command out of the input', () => {
  fc.assert(
    fc.property(statement, commentText, (text, comment) => {
      const commented = `${text} #${comment}`
      assert.equal(commandIn(commented, NO_VARS), commandIn(text, NO_VARS), commented)
    }),
    { seed: SEED, numRuns: 300 },
  )
})

test('a comment never changes what the preview shows', () => {
  fc.assert(
    fc.property(statement, commentText, angle, (text, comment, mode) => {
      const commented = `${text} #${comment}`
      assert.deepEqual(preview(commented, NO_VARS, mode), preview(text, NO_VARS, mode), commented)
    }),
    { seed: SEED, numRuns: 300 },
  )
})

test('the inputs that treated a comment as code now calculate as they do without it', () => {
  const cases: readonly [string, string][] = [
    ['2+3 # x = 4', '2+3'],
    ['map([30], tan) # a = 2', 'map([30], tan)'],
    ['a = 2 # b = 3', 'a = 2'],
    ['x+1 = 3 # y = 2', 'x+1 = 3'],
    ['f(x) = x # y = 2', 'f(x) = x'],
    ['a = 2; a*3 # c = 1', 'a = 2; a*3'],
    ['# a = 2', ''],
    ['2 == 2 # =', '2 == 2'],
  ]
  for (const [commented, plain] of cases) {
    const expected = outcomeOf(plain, 'rad')
    assert.deepEqual(outcomeOf(commented, 'rad'), expected, commented)
  }
})
