import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate, type Vars } from '../src/engine.ts'
import { typedText } from '../src/percent.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261227)
const RUNS = propertyRuns(150)
const VARS: Vars = { a: '3', b: '1/2', x: '2' }

// the shown value of an input, or that it raised, so two inputs compare as one value
const shownOf = async (input: string, vars: Vars) => {
  try {
    const { symbolic, numeric } = await calculate(input, vars)
    return { symbolic, numeric, raised: false }
  } catch {
    return { symbolic: '', numeric: '', raised: true }
  }
}

const definedName = fc.constantFrom('a', 'b')
const bracket = fc.constantFrom('(1)', '(2+x)', '(a-1)', '(x*b)', '(-1)', '(3*2)', '(b)')

test('a defined name before a bracket is a product, as the explicit product is', async () => {
  await fc.assert(
    fc.asyncProperty(definedName, bracket, async (name, inside) => {
      assert.deepEqual(
        await shownOf(`${name}${inside}`, VARS),
        await shownOf(`${name}*${inside}`, VARS),
        `${name}${inside}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a name used plainly in its own bracket is a product, as the explicit product is', async () => {
  const used = fc.tuple(fc.constantFrom('x', 'y', 'ab'), fc.constantFrom('1', '2', '1/3'))
  await fc.assert(
    fc.asyncProperty(used, async ([name, number]) => {
      const input = `${name}(${name}+${number})`
      assert.deepEqual(
        await shownOf(input, {}),
        await shownOf(`${name}*(${name}+${number})`, {}),
        input,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a call of a name that is neither defined nor used plainly stays a call', () => {
  const call = fc.tuple(
    fc.constantFrom('f', 'g', 'h'),
    fc.constantFrom('1', 'x', '2+3', 'a', '(a+1)'),
  )
  fc.assert(
    fc.property(call, ([name, argument]) => {
      const input = `${name}(${argument})`
      assert.equal(typedText(input, VARS).text, input)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a function definition is read as typed, even where its name is a defined value', () => {
  const definition = fc.tuple(
    fc.constantFrom('a', 'b', 'x', 'f'),
    fc.constantFrom('x', 't'),
    fc.constantFrom('2*x+1', 'x^2', 'a+x', '3'),
    fc.constantFrom('', '1; ', '1\n', '2;\n'),
  )
  fc.assert(
    fc.property(definition, ([name, param, body, before]) => {
      const input = `${before}${name}(${param}) = ${body}`
      assert.equal(typedText(input, VARS).text, input)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('an error after an inserted product points at the same place as typed', async () => {
  await fc.assert(
    fc.asyncProperty(fc.constantFrom('x', 'ab', 'a'), async (name) => {
      const input = `${name}(${name}+)`
      await assert.rejects(async () => await calculate(input, VARS), {
        pos: 2 * name.length + 2,
      })
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
