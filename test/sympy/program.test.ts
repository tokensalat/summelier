import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withAns, type Vars } from '../../src/engine.ts'
import { WARM_UP } from '../../src/sympy/program.ts'
import { close, compute } from './compute.ts'
import { runPython } from './pyodide.ts'

test('WARM_UP runs and simplifies sin(x)^2+cos(x)^2 to 1', async () => {
  assert.equal(await runPython(`${WARM_UP}\nstr(_warm)`), '1')
})

test('typed expressions have the right value', async () => {
  const cases: [string, number, Vars?][] = [
    ['1+2*3', 7],
    ['(7-1)/4', 1.5],
    ['-(2+3)', -5],
    ['5!', 120],
    ['2^10', 1024],
    ['sqrt(16)', 4],
    ['abs(-3)', 3],
    ['exp(2)', Math.exp(2)],
    ['ln(e)', 1],
    ['log(8, 2)', 3],
    ['log(e)', 1],
    ['log10(1000)', 3],
    ['sin(pi/2)', 1],
    ['cos(1)', Math.cos(1)],
    ['tan(1)', Math.tan(1)],
    ['asin(1)', Math.PI / 2],
    ['acos(0)', Math.PI / 2],
    ['atan(1)', Math.PI / 4],
    ['sinh(1)', Math.sinh(1)],
    ['cosh(1)', Math.cosh(1)],
    ['tanh(1)', Math.tanh(1)],
    ['sin_rad(pi/2)', 1],
    ['cos_deg(60)', 0.5],
    ['sin_deg(30)', 0.5],
    ['tan_deg(45)', 1],
    ['asin_deg(1)', 90],
    ['acos_deg(0.5)', 60],
    ['atan_deg(1)', 45],
    ['i*i', -1],
    ['a+1', 4, { a: '3' }],
    ['ans*2', 14, withAns({}, '7')],
    ['f(3)', 9, { f: 'f(x) = x^2' }],
    ['0.1000000000000000000001 - 0.1', 1e-22],
  ]
  for (const [input, want, vars] of cases) {
    const result = await compute(input, vars)
    assert.equal(result.declined, false, input)
    assert.equal(result.zero, false, input)
    assert.equal(typeof result.long, 'boolean', input)
    assert.equal(typeof result.symbolic, 'string', input)
    assert.equal(typeof result.tex, 'string', input)
    close(result.numeric, want)
  }
})

test('a free name gives a symbolic result and no number', async () => {
  const result = await compute('x+x')
  assert.equal(result.symbolic, '2*x')
  assert.equal(result.numeric, '')
})

test('a power of 302 digits is computed', async () => {
  const result = await compute('2^1000')
  assert.equal(result.symbolic, `${2n ** 1000n}`)
})

test('stored values are not resolved again, as the engine expands them', async () => {
  const stored = await compute('a', { a: 'b + 1', b: '2' })
  assert.equal(stored.numeric, '')
  assert.equal((await compute(`(${stored.symbolic}) - (b+1)`)).symbolic, '0', stored.symbolic)

  const inBody = await compute('f(3)', { f: 'f(x) = x + a', a: 'x', x: '7' })
  assert.equal(inBody.numeric, '')
  assert.equal((await compute(`(${inBody.symbolic}) - (x+3)`)).symbolic, '0', inBody.symbolic)
})

test('a closed value is not replaced before it is reported', async () => {
  const two = await compute('(1-tanh(200))*exp(400)')
  close(two.numeric, 2)
  close((await compute(two.symbolic!)).numeric, 2)

  const tiny = await compute('1-tanh(200)')
  assert.equal(tiny.zero, false)
  assert.ok(Number(tiny.numeric) > 0 && Number(tiny.numeric) < 1e-100, tiny.numeric)

  const scaled = await compute('x*(1-tanh(200))')
  assert.equal(scaled.declined, false)
  assert.notEqual(scaled.symbolic, '0')
})

test('a sum that cannot be told from zero is zero at the root', async () => {
  for (const input of ['1-tanh(2000)', 'sin(1)^2+cos(1)^2-1']) {
    const result = await compute(input)
    assert.equal(result.declined, false, input)
    assert.equal(result.zero, true, input)
    assert.equal(result.numeric, '0', input)
    assert.equal(result.symbolic, '', input)
  }
})

test('a sum that cannot be told from zero is declined as an operand', async () => {
  for (const input of [
    '(1-tanh(2000))*exp(4000)',
    'x*(sin(1)^2+cos(1)^2-1)',
    '1/(sin(1)^2+cos(1)^2-1)',
  ])
    assert.equal((await compute(input)).declined, true, input)
})

test('a simplified form is never a zero the value is not', async () => {
  for (const input of [
    'acos(tanh(12))',
    'acos(tanh(9))',
    'acos(1-exp(-24))',
    'acos(sqrt(1-10^-20))',
    'acos_deg(sqrt(1-10^-20))',
  ]) {
    const result = await compute(input)
    assert.equal(result.zero, false, input)
    assert.notEqual(result.symbolic, '0', input)
    assert.ok(Number(result.numeric) > 0, `${input}: ${result.numeric}`)
    if (result.symbolic !== '')
      close((await compute(result.symbolic!)).numeric, Number(result.numeric), 1e-9)
  }
  const free = await compute('x*acos(sqrt(1-10^-20))')
  assert.equal(free.declined, false)
  assert.notEqual(free.symbolic, '0')
  if (free.symbolic !== '')
    close(
      (await compute(free.symbolic!, { x: '3' })).numeric,
      Number((await compute('3*acos(sqrt(1-10^-20))')).numeric),
      1e-9,
    )
})

test('sin(x)^2+cos(x)^2 is simplified to 1', async () => {
  assert.equal((await compute('sin(x)^2+cos(x)^2')).symbolic, '1')
})

test('logarithms of small integers are still combined', async () => {
  assert.equal((await compute('ln(2)+ln(3)')).symbolic, 'ln(6)')
})

test('a simplification with two free names is kept', async () => {
  assert.equal((await compute('sin(x-y)^2+cos(x-y)^2')).symbolic, '1')
  assert.equal((await compute('(x^2-y^2)/(x-y)')).symbolic, 'x + y')
})
