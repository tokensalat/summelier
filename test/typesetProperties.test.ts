import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate, isConstant, isSolutionSet, sameGrouping, unknowns } from '../src/engine.ts'
import { preview } from '../src/preview.ts'
import { equal, evaluate, isComplex, isMatrix, isUnit, parse } from '../src/math.ts'
import { hasEngineValue } from '../src/mathjson.ts'
import { parsesTex } from '../src/tex.ts'
import { useCalcStore } from '../src/stores/calc.ts'

// one fixed seed for every property, so CI generates the same inputs on every run
const SEED = propertySeed(20261224)

// a value is the expected one to this fraction of it, or to a tiny absolute floor where it is zero
const RELATIVE_TOLERANCE = 1e-9
const ABSOLUTE_FLOOR = 1e-12
const agrees = (actual: number, expected: number, tolerance = RELATIVE_TOLERANCE) =>
  Math.abs(actual - expected) <= tolerance * Math.abs(expected) + ABSOLUTE_FLOOR

// words the input reads as a keyword, a constant, a function or a unit are not unknown names
const KEYWORDS = new Set(['ans', 'in', 'to', 'mod', 'and', 'or', 'xor', 'not'])
const unknownWord = fc
  .stringMatching(/^[a-z]{2,6}$/)
  .filter((word) => !KEYWORDS.has(word) && !isConstant(word) && !hasEngineValue(word))

// the tex without its commands, so \mathit and \cdot never count as a name written out
const namesOnly = (tex: string) => tex.replace(/\s+/g, '').replace(/\\[A-Za-z]+/g, '')

test('a result with unknown names reads back as the same result text', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 1, max: 999 }),
      unknownWord,
      unknownWord,
      async (k, a, b) => {
        const { symbolic } = await calculate(`${k} ${a} * ${b}`, {})
        assert.equal((await calculate(symbolic, {})).symbolic, symbolic)
      },
    ),
    { seed: SEED, numRuns: propertyRuns(100) },
  )
})

test('unknown names in a product typeset as KaTeX and are never glued together', async () => {
  await fc.assert(
    fc.asyncProperty(unknownWord, unknownWord, async (a, b) => {
      const { symbolicTex } = await calculate(`${a} * ${b}`, {})
      assert.ok(parsesTex(symbolicTex), symbolicTex)
      assert.ok(!namesOnly(symbolicTex).includes(a + b), symbolicTex)
      assert.ok(!namesOnly(symbolicTex).includes(b + a), symbolicTex)
      assert.ok(!symbolicTex.includes('\\mathrm'), symbolicTex)
    }),
    { seed: SEED, numRuns: propertyRuns(100) },
  )
})

// names with a known value at every sample, all positive so that roots and fractional powers are real
const SAMPLES = { x: 2, foo: 3, x_1: 5, Bit: 7 }
const NAMES = ['x', 'foo', 'x_1', 'Bit']
const POWERS = ['2', '3', '1/2', '3/2', '1/3']

const expression = fc.letrec<{ expr: string }>((tie) => ({
  expr: fc.oneof(
    { maxDepth: 3 },
    fc.constantFrom(...NAMES),
    fc.integer({ min: 1, max: 9 }).map(String),
    fc.tuple(tie('expr'), tie('expr')).map(([a, b]) => `(${a}) * (${b})`),
    fc.tuple(tie('expr'), tie('expr')).map(([a, b]) => `(${a}) / (${b})`),
    tie('expr').map((a) => `sqrt(${a})`),
    fc.tuple(tie('expr'), fc.constantFrom(...POWERS)).map(([a, p]) => `(${a})^(${p})`),
  ),
})).expr

test('a result has the same value as its input at every sample of the names', async () => {
  await fc.assert(
    fc.asyncProperty(expression, async (input) => {
      const expected = evaluate(input, SAMPLES) as unknown
      const { symbolic, symbolicTex } = await calculate(input, {})
      assert.ok(parsesTex(symbolicTex), `${input}: ${symbolicTex}`)
      const actual = evaluate(symbolic, SAMPLES) as unknown
      assert.equal(typeof actual, 'number', `${input} -> ${symbolic}`)
      assert.ok(
        agrees(actual as number, expected as number),
        `${input} -> ${symbolic}: ${actual} != ${expected}`,
      )
    }),
    { seed: SEED, numRuns: propertyRuns(100) },
  )
})

// ordinary words, each made of letters that happen to spell a unit or a unit's prefix
const ORDINARY = fc.constantFrom('drag', 'lift', 'speed', 'mint', 'dragon', 'lifted', 'bitter')

test('an ordinary name gets no unit hint, alone or beside a number', async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 9 }), ORDINARY, async (k, name) => {
      assert.equal((await calculate(name, {})).hint, undefined, name)
      assert.equal((await calculate(`${k} ${name}`, {})).hint, undefined, `${k} ${name}`)
    }),
    { seed: SEED, numRuns: propertyRuns(100) },
  )
})

// an error the app makes on purpose carries a hint, or the position of a syntax error
const isAppError = (error: unknown) => error instanceof Error && ('hint' in error || 'pos' in error)

const UNITS = ['@m', '@s', '@h', '@b', '@B', 'cm', 'km', 'bit', 'byte']
const NUMBER = fc.integer({ min: 1, max: 99 }).map(String)
const unitTerm = fc.tuple(NUMBER, fc.constantFrom(...UNITS)).map(([k, unit]) => `${k} ${unit}`)

// an expression built from the atoms it is given, with brackets, the four operators, powers and roots
const expressionOf = (atom: fc.Arbitrary<string>) =>
  fc.letrec<{ expr: string }>((tie) => ({
    expr: fc.oneof(
      { maxDepth: 3 },
      atom,
      tie('expr').map((a) => `(${a})`),
      fc
        .tuple(tie('expr'), fc.constantFrom('+', '-', '*', '/'), tie('expr'))
        .map(([a, op, b]) => `${a} ${op} ${b}`),
      fc.tuple(tie('expr'), fc.constantFrom('2', '3')).map(([a, p]) => `(${a})^${p}`),
      tie('expr').map((a) => `sqrt(${a})`),
    ),
  })).expr

// a matrix holds numbers, names and expressions of them, never another matrix
const matrixOf = (cell: fc.Arbitrary<string>) =>
  fc.tuple(cell, cell, cell, cell).map(([a, b, c, d]) => `[${a}, ${b}; ${c}, ${d}]`)

const scalar = expressionOf(fc.oneof(NUMBER, unitTerm, unknownWord, fc.constantFrom('x', 'pi')))
const operand = fc.oneof(scalar, matrixOf(scalar))

// the calculus commands take no units, so their runs compute a result rather than refuse the units
const UNIT_FREE_ATOM = fc.oneof(NUMBER, unknownWord, fc.constantFrom('x', 'pi'))
const calculusOperand = fc.oneof(
  expressionOf(UNIT_FREE_ATOM),
  matrixOf(expressionOf(UNIT_FREE_ATOM)),
)

const definition = fc.tuple(unknownWord, operand).map(([name, expr]) => `${name} = ${expr}`)

// one statement of every kind the input takes: an expression, a definition, an equation, a command, a conversion
const statement: fc.Arbitrary<string> = fc.oneof(
  operand,
  definition,
  fc.tuple(operand, operand).map(([lhs, rhs]) => `${lhs} = ${rhs}`),
  calculusOperand.map((expr) => `diff(${expr}, x)`),
  calculusOperand.map((expr) => `integrate(${expr}, x)`),
  calculusOperand.map((expr) => `limit(${expr}, x, 0)`),
  calculusOperand.map((expr) => `solve(${expr} = 0, x)`),
  fc.tuple(operand, fc.constantFrom(...UNITS)).map(([expr, unit]) => `${expr} in ${unit}`),
)

// every error calculate and preview throw is one the app made: it has a hint or a syntax position
test('arbitrary text and generated inputs only throw errors the app made', async () => {
  await fc.assert(
    fc.asyncProperty(fc.oneof(fc.string({ maxLength: 24 }), statement), async (input) => {
      for (const run of [
        async () => await calculate(input, {}),
        async () => await preview(input, {}),
      ]) {
        try {
          await run()
        } catch (error) {
          assert.ok(isAppError(error), `${JSON.stringify(input)}: ${String(error)}`)
        }
      }
    }),
    { seed: SEED, numRuns: propertyRuns(300) },
  )
})

// the result of an input, or undefined when the input fails
const resultOf = async (input: string) => {
  try {
    return await calculate(input, {})
  } catch {
    return undefined
  }
}

// a matrix as its rows, so two matrices compare item by item
// what math.js evaluates to: a number, a unit, a matrix or a list
type Value = Parameters<typeof equal>[0]

const itemsOf = (value: Value): Value => (isMatrix(value) ? value.toArray() : value)

// the same shape and, item by item, the same value; a matrix never holds a matrix, so one level is enough
const sameItems = (value: Value, expected: Value): boolean => {
  const [a, b] = [itemsOf(value), itemsOf(expected)]
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => sameItems(item, b[index]))
    )
  if (typeof a === 'number' && typeof b === 'number') return agrees(a, b)
  if (isComplex(a) && isComplex(b)) return agrees(a.re, b.re) && agrees(a.im, b.im)
  // a unit with a complex value is compared by its value, since rounding can leave a tiny real part
  if (isUnit(a) && isUnit(b) && a.equalBase(b) && a.value !== null && b.value !== null)
    return sameItems(a.value, b.value)
  return equal(a, b) === true
}

// the same meaning: the same text, or the same value at sample values of its names, so units that
// differ only in prefix (1100 cm and 11 @m) and sqrt(sqrt(aa)) and aa^(1/4) match
const samplesOf = (...texts: string[]) =>
  Object.fromEntries(
    unknowns(...texts.map((text) => parse(text))).map((name, index) => [name, 1.5 + index]),
  )

// a unit added to a number has no value at the sample values, so its meaning cannot be compared
const hasValueAtSamples = (text: string) => {
  try {
    evaluate(text, samplesOf(text))
    return true
  } catch {
    return false
  }
}

const meansSame = (text: string, other: string) => {
  if (text === other) return true
  const scope = samplesOf(text, other)
  try {
    return sameItems(evaluate(text, scope), evaluate(other, scope))
  } catch {
    return false
  }
}

// a true or false check and a single root such as x = 2 are not read back as a set; a solution set is, and must read back as the same text
test('a result typed back means the same, units included', async () => {
  let checked = 0
  await fc.assert(
    fc.asyncProperty(statement, async (input) => {
      const first = await resultOf(input)
      if (!first || (first.kind === 'eq' && !isSolutionSet(first.symbolic))) return
      checked++
      const again = await calculate(first.symbolic, {})
      if (first.kind === 'eq') {
        assert.equal(again.symbolic, first.symbolic, input)
        return
      }
      assert.ok(
        meansSame(first.symbolic, again.symbolic),
        `${input} -> ${first.symbolic} -> ${again.symbolic}`,
      )
    }),
    { seed: SEED, numRuns: propertyRuns(300) },
  )
  assert.ok(checked >= 150, `only ${checked} of 300 runs had a result to read back`)
})

// a plain expression, read back, means what it meant as typed
test('a plain expression typed back means the same as its input', async () => {
  let checked = 0
  await fc.assert(
    fc.asyncProperty(operand, async (input) => {
      const first = await resultOf(input)
      if (!first || !hasValueAtSamples(input)) return
      checked++
      const again = await calculate(first.symbolic, {})
      assert.ok(
        meansSame(input, again.symbolic),
        `${input} -> ${first.symbolic} -> ${again.symbolic}`,
      )
    }),
    { seed: SEED, numRuns: propertyRuns(300) },
  )
  assert.ok(checked >= 150, `only ${checked} of 300 runs had a value to compare`)
})

// nested implicit products, divisions and sums of names, numbers and unit terms, with brackets where typed
const nestedProduct = fc.letrec<{ expr: string }>((tie) => ({
  expr: fc.oneof(
    { maxDepth: 4 },
    fc.oneof(unknownWord, NUMBER, unitTerm),
    fc.tuple(tie('expr'), tie('expr')).map(([a, b]) => `(${a}) (${b})`),
    fc.tuple(tie('expr'), tie('expr')).map(([a, b]) => `(${a}) / (${b})`),
    fc.tuple(tie('expr'), tie('expr')).map(([a, b]) => `${a} / (${b})`),
    fc.tuple(tie('expr'), tie('expr')).map(([a, b]) => `(${a}) + (${b})`),
  ),
})).expr

// a result of a nested product reads back as the same result, or the input's own error is not hidden
test('a nested implicit product or division reads back as the same result', async () => {
  let checked = 0
  await fc.assert(
    fc.asyncProperty(nestedProduct, async (input) => {
      const first = await resultOf(input)
      if (!first) return
      checked++
      const again = await calculate(first.symbolic, {})
      if (!hasValueAtSamples(input)) return
      assert.ok(
        meansSame(input, again.symbolic),
        `${input} -> ${first.symbolic} -> ${again.symbolic}`,
      )
    }),
    { seed: SEED, numRuns: propertyRuns(300) },
  )
  assert.ok(checked >= 100, `only ${checked} of 300 runs had a result to read back`)
})

// minus, powers, factorials, matrices and conversions nested in products, quotients and sums
const groupedInput = fc.letrec<{ expr: string }>((tie) => ({
  expr: fc.oneof(
    { maxDepth: 4 },
    fc.oneof(NUMBER, unknownWord, unitTerm),
    tie('expr').map((a) => `(${a})`),
    fc
      .tuple(tie('expr'), fc.constantFrom('+', '-', '*', '/'), tie('expr'))
      .map(([a, op, b]) => `${a} ${op} ${b}`),
    fc.tuple(tie('expr'), tie('expr')).map(([a, b]) => `${a} ${b}`),
    fc.tuple(tie('expr'), fc.constantFrom('2', '3')).map(([a, p]) => `(${a})^${p}`),
    tie('expr').map((a) => `-(${a})`),
    tie('expr').map((a) => `(${a})!`),
    fc.tuple(tie('expr'), tie('expr')).map(([a, b]) => `[${a}, ${b}; 1, 2]`),
    fc.tuple(tie('expr'), fc.constantFrom('@m', 'cm')).map(([a, unit]) => `(${a}) to ${unit}`),
  ),
})).expr

// math.js alone evaluates units, lists and conversions, so only those inputs are echoed as typed
const USES_MATH_JS = /@|\[|\bto\b|\b(?:cm|km|bit|byte)\b(?!\s*\()/
// a unit name before a bracket is a product (implicitProduct.ts), which math.js alone reads as a call
const UNIT_BEFORE_BRACKET = /(?:@\w+|\b(?:cm|km|bit|byte))\s*\(/

// an echoed result groups its operands as its input does, and its tex is typeset as the text reads
test('an echoed result groups as its input does, and its tex parses', async () => {
  let checked = 0
  await fc.assert(
    fc.asyncProperty(groupedInput, async (input) => {
      const first = await resultOf(input)
      if (!first || first.numeric !== '' || !USES_MATH_JS.test(input)) return
      if (UNIT_BEFORE_BRACKET.test(input)) return
      checked++
      assert.ok(sameGrouping(parse(input), parse(first.symbolic)), `${input} -> ${first.symbolic}`)
      assert.ok(parsesTex(first.symbolicTex), `${input}: ${first.symbolicTex}`)
    }),
    { seed: SEED, numRuns: propertyRuns(300) },
  )
  assert.ok(checked >= 60, `only ${checked} of 300 runs were echoed`)
})

// a unit is upright and a variable italic in the typeset input and result alike
const UNIT_NAMES = UNITS.map((unit) => unit.replace(/^@/, ''))
const unitWord = fc.constantFrom(...UNITS)
// the Greek letters a name can be that the engine does not already define; omicron is typeset as o
const GREEK = [
  'alpha',
  'beta',
  'delta',
  'epsilon',
  'eta',
  'theta',
  'iota',
  'kappa',
  'lambda',
  'mu',
  'nu',
  'xi',
  'rho',
  'sigma',
  'upsilon',
  'chi',
  'omega',
]
// a Greek name is its letter, and oo is infinity; any other name is italic
const variableTerm = fc.oneof(
  unknownWord.filter((word) => !UNIT_NAMES.includes(word)),
  fc.constantFrom(...GREEK, 'oo'),
)
const typesetOf = (name: string) => {
  if (name === 'oo') return '\\infty'
  return GREEK.includes(name) ? `\\${name}` : `\\mathit{${name}}`
}

test('an upright unit in typeset output is a unit and an italic name is a variable', async () => {
  await fc.assert(
    fc.asyncProperty(NUMBER, unitWord, variableTerm, async (k, unit, name) => {
      const { inputTex, symbolicTex } = await calculate(`${k} ${unit} * ${name}`, {})
      const unitName = unit.replace(/^@/, '')
      for (const tex of [inputTex, symbolicTex]) {
        assert.ok(tex.includes(`\\mathrm{${unitName}}`), tex)
        assert.ok(!tex.includes(`\\mathit{${unitName}}`), tex)
        assert.ok(tex.includes(typesetOf(name)), tex)
        assert.ok(!tex.includes(`\\mathrm{${name}}`), tex)
      }
    }),
    { seed: SEED, numRuns: propertyRuns(200) },
  )
})

// the state the store saves at the current version, as the store reads it back
test('saving and restoring the calculator state changes nothing', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.oneof(statement, definition, definition), { minLength: 1, maxLength: 4 }),
      async (statements) => {
        const saved = new Map<string, string>()
        Object.assign(globalThis, {
          localStorage: {
            getItem: (key: string) => saved.get(key) ?? null,
            setItem: (key: string, value: string) => saved.set(key, value),
          },
        })
        setActivePinia(createPinia())
        const before = useCalcStore()
        await before.evaluate(statements.join('; '))
        await nextTick()
        setActivePinia(createPinia())
        const after = useCalcStore()
        const plain = (value: unknown) => JSON.parse(JSON.stringify(value))
        assert.deepEqual(plain(after.history), plain(before.history))
        assert.deepEqual(plain(after.vars), plain(before.vars))
        assert.equal(after.ans, before.ans)
      },
    ),
    { seed: SEED, numRuns: propertyRuns(50) },
  )
})

// functions whose antiderivative the engine finds in closed form
const POLYNOMIAL = fc
  .tuple(fc.integer({ min: 1, max: 5 }), fc.integer({ min: 0, max: 3 }))
  .map(([k, power]) => `${k}*x^${power}`)
const WAVE = fc
  .tuple(fc.integer({ min: 1, max: 4 }), fc.constantFrom('sin', 'cos', 'exp'))
  .map(([k, fn]) => `${fn}(${k}*x)`)
const integrand = fc.oneof(
  POLYNOMIAL,
  WAVE,
  fc.tuple(POLYNOMIAL, WAVE).map(([p, w]) => `${p} + ${w}`),
)

test('differentiating an integral gives back the integrand at sample points', async () => {
  await fc.assert(
    fc.asyncProperty(integrand, async (f) => {
      const antiderivative = (await calculate(`integrate(${f}, x)`, {})).symbolic
      const derivative = (await calculate(`diff(${antiderivative}, x)`, {})).symbolic
      for (const x of [0.31, -0.57, 1.13, -1.77]) {
        const expected = evaluate(f, { x }) as number
        const actual = evaluate(derivative, { x }) as number
        assert.ok(
          agrees(actual, expected, 1e-6),
          `${f} -> ${antiderivative} -> ${derivative} at ${x}: ${actual} != ${expected}`,
        )
      }
    }),
    { seed: SEED, numRuns: propertyRuns(100) },
  )
})
