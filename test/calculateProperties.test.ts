import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate, withAns, type Vars } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261226)
const RUNS = propertyRuns(150)
const NO_VARS: Vars = {}
const VARS: Vars = { a: '3', b: '1/2' }
const RELATIVE_TOLERANCE = 1e-12

// eigs is left out of the generators: its eigenvectors are random up to sign on some inputs (fixed on another branch)
// fraction() is left out of the solve generators too: it breaks solve (fixed on another branch)

const operand = fc.constantFrom('x', '2', '3', '1/4', '2.5', 'pi', 'sqrt(4)', 'abs(-2)', '(x+1)')
const binary = fc.constantFrom('+', '-', '*', '/', '^')
const expression = fc
  .tuple(operand, fc.array(fc.tuple(binary, operand), { maxLength: 2 }))
  .map(([first, rest]) => [first, ...rest.flat()].join(''))
const small = fc.integer({ min: -5, max: 5 })
const matrix = fc
  .array(small, { minLength: 4, maxLength: 4 })
  .map(([a, b, c, d]) => `[[${a}, ${b}], [${c}, ${d}]]`)

// the whole result or the error it raised, so two calls compare as one value
const outcomeOf = (input: string, vars: Vars = NO_VARS) => {
  try {
    return calculate(input, vars)
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}

// the shown value that matters: its symbolic and numeric text, and whether it raised
const shownOf = (input: string, vars: Vars = NO_VARS) => {
  try {
    const { symbolic, numeric } = calculate(input, vars)
    return { symbolic, numeric, raised: false }
  } catch {
    return { symbolic: '', numeric: '', raised: true }
  }
}

const valueOf = (text: string): number | undefined => {
  try {
    const value: unknown = evaluate(text, {})
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
  } catch {
    return undefined
  }
}

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))

const statement = fc.oneof(
  expression,
  expression.map((e) => `simplify(${e})`),
  expression.map((e) => `diff(${e}, x)`),
  expression.map((e) => `integrate(${e}, x)`),
  expression.map((e) => `solve(${e} = 0, x)`),
  matrix.map((m) => `inv(${m})`),
  matrix.map((m) => `det(${m})`),
  matrix.map((m) => `lup(${m})`),
  matrix.map((m) => `qr(${m})`),
  matrix.map((m) => `sqrtm(${m})`),
)

test('the same input and vars give the same result on every call, with another input between', () => {
  fc.assert(
    fc.property(statement, (input) => {
      const first = outcomeOf(input, VARS)
      outcomeOf('2*3', VARS)
      assert.deepEqual(outcomeOf(input, VARS), first, input)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

const COMMANDS = [
  (arg: string) => arg,
  (arg: string) => `simplify(${arg})`,
  (arg: string) => `diff(${arg}, x)`,
  (arg: string) => `integrate(${arg}, x)`,
]
const command = fc.constantFrom(...COMMANDS)

test('brackets around a command argument change nothing', () => {
  fc.assert(
    fc.property(expression, command, (arg, wrap) => {
      assert.deepEqual(shownOf(wrap(`(${arg})`), VARS), shownOf(wrap(arg), VARS), wrap(arg))
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a command must stand alone, so brackets around a whole input are for plain expressions only
test('brackets around a whole expression change nothing', () => {
  fc.assert(
    fc.property(expression, (input) => {
      const plain = shownOf(input, VARS)
      assert.deepEqual(shownOf(`(${input})`, VARS), plain, input)
      assert.deepEqual(shownOf(`((${input}))`, VARS), plain, input)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// the same expression with a name where one side has its value written inline
// a value is bracketed where it is written inline, so 1/2 keeps its place in a quotient
const namedTerm = fc.constantFrom(
  ['a', '(3)'],
  ['b', '(1/2)'],
  ['2', '2'],
  ['x', 'x'],
  ['(x+1)', '(x+1)'],
  ['(a-1)', '((3)-1)'],
)
const namedAndInline = fc
  .tuple(namedTerm, fc.array(fc.tuple(binary, namedTerm), { maxLength: 2 }))
  .map(([first, rest]) => ({
    named: [first[0], ...rest.flatMap(([op, term]) => [op, term[0]])].join(''),
    inline: [first[1], ...rest.flatMap(([op, term]) => [op, term[1]])].join(''),
  }))

test('a name with a value gives the same result as the value written inline, in a command too', () => {
  fc.assert(
    fc.property(namedAndInline, command, ({ named, inline }, wrap) => {
      assert.deepEqual(
        shownOf(wrap(named), VARS),
        shownOf(wrap(inline), NO_VARS),
        `${wrap(named)} vs ${wrap(inline)}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a wrapper keeps its own display, so only the value it shows is compared
const numberLiteral = fc.constantFrom('0.1', '0.25', '2', '1/8', '3.75', '1e3')
test('bignumber(), number() and fraction() of a number have the same value as the number', () => {
  fc.assert(
    fc.property(
      numberLiteral,
      fc.constantFrom('bignumber', 'number', 'fraction'),
      (literal, wrapper) => {
        const bare = valueOf(calculate(literal, NO_VARS).numeric)
        const wrapped = valueOf(calculate(`${wrapper}(${literal})`, NO_VARS).numeric)
        assert.ok(bare !== undefined && wrapped !== undefined, `${wrapper}(${literal})`)
        assert.ok(agrees(wrapped, bare), `${wrapper}(${literal}): ${wrapped} != ${bare}`)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a wrapper around an expression has the value of the expression', () => {
  fc.assert(
    fc.property(expression, fc.constantFrom('number', 'bignumber'), (input, wrapper) => {
      const bare = valueOf(calculate(input, VARS).numeric)
      if (bare === undefined) return
      const wrapped = valueOf(calculate(`${wrapper}(${input})`, VARS).numeric)
      assert.ok(wrapped !== undefined, `${wrapper}(${input})`)
      assert.ok(agrees(wrapped, bare), `${wrapper}(${input}): ${wrapped} != ${bare}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a number written next to a name or a bracket is a product, and it reads as the explicit product;
// two bare letters side by side are one name, so only a bracket is written after a letter.
// A name right before a bracket is a product too: the bracket uses the name, so it is a value there.
const implicitPair = fc.tuple(
  fc.integer({ min: 2, max: 9 }),
  fc.constantFrom('x', 'a', '(x+1)', '(x-2)', 'b'),
  fc.constantFrom('(x+1)', '(a-1)', '(x-2)', '(b+x)'),
  fc.constantFrom('x', 'a', 'b'),
)
test('implicit multiplication gives the same result as the explicit one', () => {
  fc.assert(
    fc.property(implicitPair, command, ([n, factor, other, name], wrap) => {
      assert.deepEqual(
        shownOf(wrap(`${n}${factor}`), VARS),
        shownOf(wrap(`${n}*${factor}`), VARS),
        `${wrap(`${n}${factor}`)} vs ${wrap(`${n}*${factor}`)}`,
      )
      assert.deepEqual(
        shownOf(`(${factor})${other}`, VARS),
        shownOf(`(${factor})*${other}`, VARS),
        `(${factor})${other}`,
      )
      assert.deepEqual(
        shownOf(wrap(`${name}(${name}+1)`), VARS),
        shownOf(wrap(`${name}*(${name}+1)`), VARS),
        `${wrap(`${name}(${name}+1)`)} vs ${wrap(`${name}*(${name}+1)`)}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('the numeric text of a result reads back to the same value', () => {
  fc.assert(
    fc.property(expression, (input) => {
      const { numeric } = calculate(input, VARS)
      const value = valueOf(numeric)
      if (value === undefined) return
      const back = valueOf(calculate(numeric, NO_VARS).numeric)
      assert.ok(back !== undefined && agrees(back, value), `${input} -> ${numeric} -> ${back}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('ans holds a result that reads back to the same value, alone and in a sum', () => {
  fc.assert(
    fc.property(expression, (input) => {
      const first = calculate(input, VARS)
      const value = valueOf(first.numeric)
      if (value === undefined || first.ans === undefined || first.ans === '') return
      const alone = valueOf(calculate('ans', withAns(VARS, first.ans)).numeric)
      assert.ok(alone !== undefined && agrees(alone, value), `ans of ${input}: ${first.ans}`)
      const summed = valueOf(calculate('ans + 1', withAns(VARS, first.ans)).numeric)
      assert.ok(summed !== undefined && agrees(summed, value + 1), `ans + 1 of ${input}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a name right before a bracket is a product, as x*(x+1) is', () => {
  assert.deepEqual(shownOf('x(x+1)', NO_VARS), shownOf('x*(x+1)', NO_VARS))
})

test('a defined number before a bracket is a product, as a*(a-1) is', () => {
  assert.deepEqual(shownOf('a(a-1)', VARS), shownOf('a*(a-1)', VARS))
  assert.equal(calculate('a(a-1)', VARS).numeric, '6')
})
