import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { calculate, typesetInput, type Vars, type Angle } from '../src/engine.ts'
import { preview } from '../src/preview.ts'
import { effectiveSource, plan } from '../src/graph.ts'
import { ansLead } from '../src/recall.ts'
import { useCalcStore } from '../src/stores/calc.ts'
import { useGraphStore } from '../src/stores/graph.ts'
import { outcome } from './unicodeOperatorOutcome.ts'

const ascii = (input: string) => input.replaceAll('×', '*').replaceAll('÷', '/')

test('× and ÷ are read as * and /', () => {
  assert.equal(calculate('2×3', {}).numeric, '6')
  assert.equal(calculate('6÷3', {}).numeric, '2')
})

const INPUTS = [
  '2×3+8÷4',
  '2×-20% off 100',
  '50% of 8÷2',
  '2x×3',
  'a=2×3',
  'f(x)=x÷2',
  '2×x=8',
  'x÷2=3',
  '[1,2]×[3;4]',
  'simplify(2×x×3÷6)',
  'diff(x×x, x)',
  'integrate(x÷2, x, 0, 2)',
  'solve(2×x=4, x)',
  'sin(90×2÷4)',
  'x×sin(x)',
  '1÷0',
  '2×',
  '×3',
  '2×÷3',
  '(6÷',
  '2×@',
  '2××3',
  '2×3 # half ÷ of ×',
]

test('every result and error is that of the * and / spelling, in rad and deg', () => {
  for (const angle of ['rad', 'deg'] as const)
    for (const input of INPUTS)
      assert.deepEqual(
        outcome(() => calculate(input, {}, false, angle)),
        outcome(() => calculate(ascii(input), {}, false, angle)),
        `${input} (${angle})`,
      )
})

test('the typeset input and the live preview are those of the * and / spelling', () => {
  const vars: Vars = {}
  for (const angle of ['rad', 'deg'] as Angle[])
    for (const input of INPUTS) {
      const code = input.split('#')[0]
      assert.deepEqual(
        outcome(() => typesetInput(code, vars, angle)),
        outcome(() => typesetInput(ascii(code), vars, angle)),
        `typesetInput ${input} (${angle})`,
      )
      assert.deepEqual(
        preview(input, vars, angle),
        preview(ascii(input), vars, angle),
        `preview ${input} (${angle})`,
      )
    }
})

test('× and ÷ in a string or a comment stay as typed', () => {
  // a list of strings is a value; concat is only typeset, since calculate takes no string result
  assert.equal(calculate('["×","÷"]', {}).symbolic, '["×", "÷"]')
  const call = 'concat("×","÷")'
  assert.match(typesetInput(call), /"×".*"÷"/)
  assert.match(preview(call, {})?.inputTex ?? '', /"×".*"÷"/)
  // code is rewritten around the string, the string itself is not
  assert.match(typesetInput('concat("×", string(6÷3))'), /"×".*\\frac\{6\}\{3\}/)
  assert.equal(calculate('2×3 # ×÷', {}).numeric, '6')
})

beforeEach(() => {
  const saved = new Map<string, string>()
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => saved.set(k, v),
    },
  })
  setActivePinia(createPinia())
})

/** What the Graph tab holds after `input` is entered: each curve's values, and the error. */
function graphed(input: string) {
  setActivePinia(createPinia())
  const g = useGraphStore()
  const vars = useCalcStore().scope()
  g.submit(input)
  return {
    error: g.error,
    curves: g.curves.map((c) => {
      const curve = plan(effectiveSource(c, 'rad', vars), vars)
      return [-3, 0.5, 4].map((x) => curve.at(x, {}))
    }),
  }
}

test('typed graph curves read × and ÷', () => {
  assert.deepEqual(graphed('2×x'), { error: '', curves: [[-6, 1, 8]] })
  assert.deepEqual(graphed('x÷2'), { error: '', curves: [[-1.5, 0.25, 2]] })
  for (const input of ['x×sin(x)', '50% of x×2', '2×', 'x÷÷2', 'simplify(2×x)', '2×x; x÷2'])
    assert.deepEqual(graphed(input), graphed(ascii(input)), input)
})

test('a lone × or ÷ on an empty input continues the last result', () => {
  for (const op of ['×', '÷'])
    assert.deepEqual(ansLead('', op, { hasAns: true, leader: '..' }), {
      text: `ans${op}`,
      caret: 4,
    })
})
