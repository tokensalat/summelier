import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from '../propertyOptions.ts'
import { disposePinia, createPinia, setActivePinia, type Pinia } from 'pinia'
import { nextTick } from 'vue'
import { useCalcStore, type Entry } from '../../src/stores/calc.ts'

// one fixed seed, so every run generates the same programs
const SEED = propertySeed(20261225)
const RUNS = propertyRuns(40)
// results past this are left out: the model and math.js agree on whole numbers only within it
const LIMIT = 1e12
const PARAMETER = 'x'
const VARIABLES = ['a', 'b', 'c']
const FUNCTIONS = ['f', 'g']

type Operator = '+' | '-' | '*'
type Expression =
  | { readonly kind: 'literal'; readonly value: number }
  | { readonly kind: 'name'; readonly name: string }
  | {
      readonly kind: 'binary'
      readonly operator: Operator
      readonly left: Expression
      readonly right: Expression
    }

type Step =
  | { readonly kind: 'set'; readonly name: string; readonly expression: Expression }
  | { readonly kind: 'show'; readonly expression: Expression }
  | { readonly kind: 'define'; readonly name: string; readonly body: Expression }
  | { readonly kind: 'call'; readonly name: string; readonly argument: Expression }
  | { readonly kind: 'reload' }

/** A function as the model keeps it: its body with the values its names had when it was defined. */
interface Closure {
  readonly body: Expression
  readonly values: ReadonlyMap<string, number>
}

const render = (expression: Expression): string => {
  switch (expression.kind) {
    case 'literal':
      return expression.value < 0 ? `(${expression.value})` : String(expression.value)
    case 'name':
      return expression.name
    case 'binary':
      return `(${render(expression.left)} ${expression.operator} ${render(expression.right)})`
  }
}

const apply = (operator: Operator, left: number, right: number): number => {
  switch (operator) {
    case '+':
      return left + right
    case '-':
      return left - right
    case '*':
      return left * right
  }
}

/** The value of an expression, or undefined when a name has none or a step leaves the range the model trusts. */
function valueOf(expression: Expression, values: ReadonlyMap<string, number>): number | undefined {
  switch (expression.kind) {
    case 'literal':
      return expression.value
    case 'name':
      return values.get(expression.name)
    case 'binary': {
      const left = valueOf(expression.left, values)
      const right = valueOf(expression.right, values)
      if (left === undefined || right === undefined) return undefined
      const result = apply(expression.operator, left, right)
      return Math.abs(result) <= LIMIT ? result : undefined
    }
  }
}

const namesIn = (expression: Expression): string[] => {
  switch (expression.kind) {
    case 'literal':
      return []
    case 'name':
      return [expression.name]
    case 'binary':
      return [...namesIn(expression.left), ...namesIn(expression.right)]
  }
}

const expressionOver = (names: readonly string[]): fc.Arbitrary<Expression> => {
  const leaf = fc.oneof(
    fc.integer({ min: -9, max: 9 }).map((value): Expression => ({ kind: 'literal', value })),
    ...(names.length > 0
      ? [fc.constantFrom(...names).map((name): Expression => ({ kind: 'name', name }))]
      : []),
  )
  return fc.letrec((tie) => ({
    expression: fc.oneof(
      { depthSize: 'small' },
      leaf,
      fc
        .tuple(fc.constantFrom<Operator>('+', '-', '*'), tie('expression'), tie('expression'))
        .map(([operator, left, right]): Expression => ({
          kind: 'binary',
          operator,
          left: left as Expression,
          right: right as Expression,
        })),
    ),
  })).expression as fc.Arbitrary<Expression>
}

const stepArbitrary: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    kind: fc.constant('set' as const),
    name: fc.constantFrom(...VARIABLES),
    expression: expressionOver(VARIABLES),
  }),
  fc.record({ kind: fc.constant('show' as const), expression: expressionOver(VARIABLES) }),
  fc.record({
    kind: fc.constant('define' as const),
    name: fc.constantFrom(...FUNCTIONS),
    body: expressionOver([...VARIABLES, PARAMETER]),
  }),
  fc.record({
    kind: fc.constant('call' as const),
    name: fc.constantFrom(...FUNCTIONS),
    argument: expressionOver(VARIABLES),
  }),
  fc.constant<Step>({ kind: 'reload' }),
)

let activePinia: Pinia | undefined

/** A page load over `storage`: the previous page's stores stop saving, as a real reload would. */
function loadPage(storage: Map<string, string>) {
  if (activePinia) disposePinia(activePinia)
  Object.assign(globalThis, {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  })
  activePinia = createPinia()
  setActivePinia(activePinia)
  return useCalcStore()
}

/** Whether a shown numeric is the model's value; 0 and -0 are one number, and an empty numeric shows none. */
const showsValue = (shown: string | undefined, want: number): boolean =>
  shown !== undefined && shown !== '' && Number(shown) + 0 === want + 0

async function expectNumeric(
  store: ReturnType<typeof useCalcStore>,
  statement: string,
  want: number,
) {
  const entry: Entry | undefined = (await store.evaluate(statement)).at(-1)
  assert.equal(entry?.error, undefined, statement)
  assert.ok(showsValue(entry?.numeric, want), `${statement} -> ${entry?.symbolic} want ${want}`)
}

/** Runs a program against the store and a model of the variables and functions, reloading the page where it says. */
async function runProgram(program: readonly Step[]): Promise<void> {
  const storage = new Map<string, string>()
  let store = loadPage(storage)
  const values = new Map<string, number>()
  const closures = new Map<string, Closure>()
  for (const step of program) {
    if (step.kind === 'reload') {
      await nextTick() // the save follows the last change on the next tick
      store = loadPage(storage)
      continue
    }
    if (step.kind === 'define') {
      if (namesIn(step.body).some((name) => name !== PARAMETER && !values.has(name))) continue
      const statement = `${step.name}(${PARAMETER}) = ${render(step.body)}`
      const entry = (await store.evaluate(statement)).at(-1)
      assert.equal(entry?.error, undefined, statement)
      closures.set(step.name, { body: step.body, values: new Map(values) })
      continue
    }
    if (step.kind === 'call') {
      const closure = closures.get(step.name)
      const argument = valueOf(step.argument, values)
      if (!closure || argument === undefined) continue
      const want = valueOf(closure.body, new Map([...closure.values, [PARAMETER, argument]]))
      if (want !== undefined)
        await expectNumeric(store, `${step.name}(${render(step.argument)})`, want)
      continue
    }
    const want = valueOf(step.expression, values)
    if (want === undefined) continue
    if (step.kind === 'set') {
      await expectNumeric(store, `${step.name} = ${render(step.expression)}`, want)
      values.set(step.name, want)
    } else {
      await expectNumeric(store, render(step.expression), want)
    }
  }
  await nextTick()
  store = loadPage(storage)
  for (const [name, value] of values) await expectNumeric(store, name, value)
  for (const [name, closure] of closures) {
    const want = valueOf(closure.body, new Map([...closure.values, [PARAMETER, 2]]))
    if (want !== undefined) await expectNumeric(store, `${name}(2)`, want)
  }
}

test('the calculator agrees with a model of variables and functions across reloads', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(stepArbitrary, { minLength: 1, maxLength: 14 }), runProgram),
    { seed: SEED, numRuns: RUNS },
  )
})
