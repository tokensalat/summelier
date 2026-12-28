import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import {
  calculate,
  commandIn,
  hasEquation,
  isEquationOrSet,
  ownedNames,
  splitStatements,
  type Result,
  type Vars,
} from '../src/engine.ts'
import type { Angle } from '../src/degrees.ts'
import { plan } from '../src/graph.ts'
import { inputInsert } from '../src/recall.ts'
import { maskComments } from '../src/cas.ts'
import { owedClosers, preview } from '../src/preview.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261225)
const NO_VARS: Vars = {}
// slow inputs (large exponents) make a high multiplier take over an hour, so it is capped
const MAX_RUN_MULTIPLIER = 2
const RUNS = propertyRuns(300, process.env, MAX_RUN_MULTIPLIER)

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
)
const operator = fc.constantFrom('+', '-', '*', '/', '^', ' ', ' of ', ' % ', '%')
const expression = fc
  .tuple(atom, fc.array(fc.tuple(operator, atom), { maxLength: 2 }))
  .map(([first, rest]) => [first, ...rest.flat()].join(''))
const variable = fc.constantFrom('x', 'a', 'b', 'y')
const setValue = fc.constantFrom('2', '-2', '0', '4')

// one statement: an expression, an equation, a definition, a command or a solution set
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

// several statements separated by ';', as a line of statements is typed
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

type Failure = { readonly error: string; readonly hint?: string; readonly pos?: number }

/** calculate's whole result, or the error message and hint it throws. */
async function outcomeOf(input: string, mode: Angle = 'rad'): Promise<Result | Failure> {
  try {
    return await calculate(input, NO_VARS, false, mode)
  } catch (error) {
    const { message, hint, pos } = error as Error & { hint?: string; pos?: number }
    return { error: message, hint, pos }
  }
}

/** An outcome without its error position, for inputs where a comment moves the positions it reports. */
function withoutPos(outcome: Result | Failure): Result | Omit<Failure, 'pos'> {
  if (!('error' in outcome)) return outcome
  return { error: outcome.error, hint: outcome.hint }
}

/** The places inside a bracket of `input`, as the index of the character a line break would go before. */
function insideBrackets(input: string): number[] {
  const places: number[] = []
  let depth = 0
  for (let index = 0; index < input.length; index++) {
    if (depth > 0) places.push(index)
    if ('([{'.includes(input[index])) depth++
    else if (')]}'.includes(input[index])) depth--
  }
  return places
}

// the minimum share of generated inputs that must calculate, so a generator that fails every time cannot pass
const MIN_SUCCESSES = RUNS / 2

test('a comment after a statement never changes what calculate returns', async () => {
  let calculated = 0
  await fc.assert(
    fc.asyncProperty(statement, commentText, angle, async (input, comment, mode) => {
      const expected = await outcomeOf(input, mode)
      if (!('error' in expected)) calculated++
      assert.deepEqual(await outcomeOf(`${input} #${comment}`, mode), expected, input)
    }),
    { seed: SEED, numRuns: RUNS },
  )
  assert.ok(calculated >= MIN_SUCCESSES, `only ${calculated} of ${RUNS} statements calculated`)
})

test('a comment on a line inside brackets reads as the line break it replaces', async () => {
  let applied = 0
  await fc.assert(
    fc.asyncProperty(
      statement,
      commentText,
      fc.nat(),
      angle,
      async (input, comment, pick, mode) => {
        const places = insideBrackets(input)
        if (places.length === 0) return
        applied++
        const at = places[pick % places.length]
        const plain = `${input.slice(0, at)}\n${input.slice(at)}`
        const commented = `${input.slice(0, at)} #${comment}\n${input.slice(at)}`
        assert.deepEqual(
          withoutPos(await outcomeOf(commented, mode)),
          withoutPos(await outcomeOf(plain, mode)),
          commented,
        )
        assert.deepEqual(
          await preview(commented, NO_VARS, mode),
          await preview(plain, NO_VARS, mode),
          commented,
        )
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
  assert.ok(applied >= MIN_SUCCESSES, `only ${applied} of ${RUNS} statements had brackets`)
})

test('a comment on a line of its own is not a statement, and a comment before a line break keeps its statement', async () => {
  await fc.assert(
    fc.asyncProperty(statement, statement, commentText, async (first, second, comment) => {
      assert.deepEqual(splitStatements(`#${comment}\n${first}`), [first])
      const [before, after] = splitStatements(`${first} #${comment}\n${second}`)
      assert.equal(before, `${first} #${comment}`.trim())
      assert.deepEqual(await outcomeOf(before), await outcomeOf(first), before)
      assert.deepEqual(await outcomeOf(after), await outcomeOf(second), after)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a comment-only statement after ; or a line break is dropped', () => {
  fc.assert(
    fc.property(statement, commentText, (text, comment) => {
      assert.deepEqual(splitStatements(`${text}; #${comment}`), [text])
      assert.deepEqual(splitStatements(`#${comment}\n${text}`), [text])
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a comment never makes a statement an equation or a solution set', () => {
  fc.assert(
    fc.property(statement, commentText, (text, comment) => {
      const commented = `${text} #${comment}`
      assert.equal(hasEquation(commented), hasEquation(text), commented)
      assert.equal(isEquationOrSet(commented), isEquationOrSet(text), commented)
    }),
    { seed: SEED, numRuns: propertyRuns(500, process.env, MAX_RUN_MULTIPLIER) },
  )
})

test('an equals sign only inside a comment never makes an equation', () => {
  fc.assert(
    fc.property(expression, commentText, (body, comment) => {
      assert.equal(hasEquation(`${body} #${comment}=${comment}`), hasEquation(body))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('an equals sign inside a double-quoted string never makes an equation', () => {
  fc.assert(
    fc.property(expression, fc.constantFrom('a=b', '==', 'x = 2', '=', 'in {2}'), (body, text) => {
      const quoted = `${body} + "${text}"`
      assert.equal(hasEquation(quoted), hasEquation(body), quoted)
      assert.equal(isEquationOrSet(quoted), isEquationOrSet(body), quoted)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a double quote with no closing quote is code, so it does not hide the statements after it', () => {
  fc.assert(
    fc.property(
      expression,
      expression,
      fc.constantFrom('abc', 'x = 2', '5'),
      (left, right, text) => {
        assert.deepEqual(splitStatements(`${left}" ; ${right}`).at(-1), right)
        assert.deepEqual(splitStatements(`"${text}\n${right}`).at(-1), right)
      },
    ),
    { seed: SEED, numRuns: RUNS },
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
    { seed: SEED, numRuns: RUNS },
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
    { seed: SEED, numRuns: RUNS },
  )
})

test('a comment never makes a command out of the input', () => {
  fc.assert(
    fc.property(statement, commentText, (text, comment) => {
      const commented = `${text} #${comment}`
      assert.equal(commandIn(commented, NO_VARS), commandIn(text, NO_VARS), commented)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a comment never changes what the preview shows, and expressions show a value', async () => {
  let shown = 0
  await fc.assert(
    fc.asyncProperty(expression, commentText, angle, async (text, comment, mode) => {
      const commented = `${text} #${comment}`
      const expected = await preview(text, NO_VARS, mode)
      if (expected?.numeric || expected?.symbolic) shown++
      assert.deepEqual(await preview(commented, NO_VARS, mode), expected, commented)
    }),
    { seed: SEED, numRuns: RUNS },
  )
  assert.ok(shown >= MIN_SUCCESSES, `only ${shown} of ${RUNS} expressions showed a value`)
})

/** The curve a plotted expression draws: its variable, sliders and a value, or the error it throws. */
function plotOf(src: string): object {
  try {
    const curve = plan(src, NO_VARS)
    const sliders = Object.fromEntries(curve.free.map((name) => [name, 1]))
    return { x: curve.x, free: curve.free, value: curve.at(1.5, sliders) }
  } catch (error) {
    return { error: (error as Error).message }
  }
}

test('a comment never changes the curve an expression plots', () => {
  fc.assert(
    fc.property(expression, commentText, (src, comment) => {
      assert.deepEqual(plotOf(`${src} #${comment}`), plotOf(src), src)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a comment-only line is refused as a curve, as it is as a calculation', () => {
  fc.assert(
    fc.property(commentText, (comment) => {
      assert.ok('error' in plotOf(`#${comment}`), comment)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the reported comment cases calculate as they do without the comment', async () => {
  const cases: readonly [string, string][] = [
    ['2+3 # x = 4', '2+3'],
    ['map([30], tan) # a = 2', 'map([30], tan)'],
    ['a = 2 # b = 3', 'a = 2'],
    ['x+1 = 3 # y = 2', 'x+1 = 3'],
    ['f(x) = x # y = 2', 'f(x) = x'],
    ['a = 2; a*3 # c = 1', 'a = 2; a*3'],
    ['# a = 2', ''],
    ['2 == 2 # =', '2 == 2'],
    ['a = # c', 'a = '],
    ['(20% # c\n of 50)', '(20%\n of 50)'],
    ['diff(x^2, # c\nx)', 'diff(x^2, \nx)'],
    ['solve(x^2=4, # v\nx)', 'solve(x^2=4, \nx)'],
    ['f(x # c\n) = 2x', 'f(x \n) = 2x'],
  ]
  for (const [commented, plain] of cases) {
    assert.deepEqual(await outcomeOf(commented), await outcomeOf(plain), commented)
  }
})

test('a comment inside a solve shows the same preview as the line break it replaces', async () => {
  assert.deepEqual(
    await preview('solve(# hi\n x^2 = 4, x)', NO_VARS),
    await preview('solve(\n x^2 = 4, x)', NO_VARS),
  )
})

test('a plotted expression with a comment with an equals sign plots as the expression does', () => {
  assert.deepEqual(plotOf('x^2 # a = 1'), plotOf('x^2'))
  assert.throws(() => plan('# a = 2', NO_VARS), { message: 'Nothing to calculate' })
})

const transpose = fc.constantFrom(
  "A'",
  "(A)'",
  "A''",
  "(A+B)'",
  "x'",
  "[1, 2]'",
  "2'",
  "A!'",
  "20%'",
  "2.'",
  "α'",
  "Ä'",
)
// what a quoted string may hold: its marks, a line break and a comment mark must all stay inside it
const quotedText = fc.constantFrom('a;b', 'a=b', 'x = 2', '#c', 'in {2}', 'a\nb', '==')
const typedText = fc.oneof(
  fc.constant(''),
  expression,
  fc.tuple(expression, fc.constantFrom(' + ', '*', '^', ' - ')).map(([body, op]) => `${body}${op}`),
)
// a past input as the calculator keeps it: an expression, which pastes as a body, or a definition
const pastInput = fc.oneof(
  expression,
  fc.tuple(variable, expression).map(([name, body]) => `${name} = ${body}`),
)
const resultsOf = (text: string) =>
  Promise.all(splitStatements(text).map(async (part) => await outcomeOf(part)))
const calculated = (results: readonly (Result | Failure)[]) =>
  results.length > 0 && results.every((result) => !('error' in result))

test('a single-quoted string never splits a statement or makes an equation', () => {
  fc.assert(
    fc.property(expression, quotedText, (body, text) => {
      const quoted = `${body} + '${text}'`
      assert.equal(hasEquation(quoted), hasEquation(body), quoted)
      assert.equal(isEquationOrSet(quoted), isEquationOrSet(body), quoted)
      assert.equal(splitStatements(quoted).length, 1, quoted)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a transpose quote never opens a string, so the text after it is code', () => {
  const right = fc.oneof(
    expression,
    fc.tuple(expression, transpose).map(([e, t]) => `${e} + ${t}`),
  )
  fc.assert(
    fc.property(transpose, right, (value, rest) => {
      assert.equal(splitStatements(`${value}; ${rest}`).length, 2, `${value}; ${rest}`)
      assert.equal(hasEquation(`${value} = ${rest}`), true, value)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a transpose after factorial is read the same in degree mode as its bracketed form', async () => {
  const vars = { A: '[1, 2; 3, 4]' }
  assert.deepEqual(
    await calculate("A!'*sin(30)", vars, false, 'deg'),
    await calculate("(A!)'*sin(30)", vars, false, 'deg'),
  )
})

test('a comment after an error at the end of the input keeps the error position', async () => {
  let refused = 0
  await fc.assert(
    fc.asyncProperty(
      expression,
      fc.constantFrom('+', '*', '^', '-', '/'),
      commentText,
      angle,
      async (body, operator, comment, mode) => {
        const input = `${body}${operator}`
        const expected = await outcomeOf(input, mode)
        if ('error' in expected) refused++
        assert.deepEqual(await outcomeOf(`${input} #${comment}`, mode), expected, input)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
  assert.ok(refused >= MIN_SUCCESSES, `only ${refused} of ${RUNS} inputs were refused`)
})

test('a recalled input with a comment pastes as the input without it does', async () => {
  let pasted = 0
  await fc.assert(
    fc.asyncProperty(typedText, pastInput, commentText, async (typed, past, comment) => {
      const at = typed.length
      const expected = inputInsert(past)(typed, at, at).text
      const actual = inputInsert(`${past} #${comment}`)(typed, at, at).text
      assert.deepEqual(await resultsOf(actual), await resultsOf(expected), actual)
      if (calculated(await resultsOf(expected))) pasted++
    }),
    { seed: SEED, numRuns: RUNS },
  )
  assert.ok(pasted >= MIN_SUCCESSES, `only ${pasted} of ${RUNS} pastes calculated`)
})

test('a recalled input pasted after typed text with a comment starts on the next line', async () => {
  await fc.assert(
    fc.asyncProperty(expression, pastInput, commentText, async (typed, past, comment) => {
      const commentedTyped = `${typed} #${comment}`
      const pasted = inputInsert(past)(commentedTyped, commentedTyped.length, commentedTyped.length)
      assert.deepEqual(
        await resultsOf(pasted.text),
        await resultsOf(`${typed}\n${past}`),
        pasted.text,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a recalled input pasted with the caret inside a comment stays inside that comment', async () => {
  await fc.assert(
    fc.asyncProperty(
      expression,
      expression,
      commentText,
      commentText,
      async (typed, past, comment, tail) => {
        // a tail that is not blank keeps the caret inside the comment, not at its end
        const text = `${typed} #${comment}z${tail}`
        const caret = typed.length + 2 + comment.length
        const pasted = inputInsert(past)(text, caret, caret).text
        assert.deepEqual(await resultsOf(pasted), await resultsOf(typed), pasted)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a recalled input replacing a selection reads as the input without its comment', async () => {
  await fc.assert(
    fc.asyncProperty(
      expression,
      expression,
      commentText,
      fc.constantFrom('', ' + 1'),
      async (before, past, comment, after) => {
        const text = `${before}${past}${after}`
        const start = before.length
        const end = start + past.length
        const plain = inputInsert(past)(text, start, end).text
        const commented = inputInsert(`${past} #${comment}`)(text, start, end).text
        assert.deepEqual(await resultsOf(commented), await resultsOf(plain), commented)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a recalled body pasted before code keeps that code outside any comment', () => {
  fc.assert(
    fc.property(expression, expression, expression, commentText, (before, past, after, comment) => {
      const text = `${before} * ${after}`
      const at = before.length
      const edited = inputInsert(`${past} #${comment}`)(text, at, at).text
      assert.ok(maskComments(edited).endsWith(` * ${after}`), edited)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the reported comment cases keep their error positions', async () => {
  assert.equal(
    ((await outcomeOf('2+ # c')) as Failure).pos,
    ((await outcomeOf('2+')) as Failure).pos,
  )
  assert.equal(((await outcomeOf('2+ # c')) as Failure).pos, 2)
})

test('a single-quoted statement after a line that ends a value stays whole, with or without a comment', () => {
  fc.assert(
    fc.property(
      fc.oneof(expression, transpose),
      fc.option(commentText, { nil: undefined }),
      quotedText,
      (line, comment, text) => {
        const first = comment === undefined ? line : `${line} #${comment}`
        const quoted = `'${text}'`
        assert.deepEqual(splitStatements(`${first}\n${quoted}`), [first.trim(), quoted], first)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a balanced line before a line break and a quoted string owes no closer', () => {
  fc.assert(
    fc.property(expression, (line) => {
      assert.deepEqual(owedClosers(`${line}\n'a(b'`), owedClosers(line), line)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
