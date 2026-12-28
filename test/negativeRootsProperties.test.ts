import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'
import { evaluate, parse } from '../src/math.ts'
import { toSolverMathJson } from '../src/mathjson.ts'

// one fixed seed, so every run generates the same equations
const SEED = propertySeed(20261226)
const RUNS = propertyRuns(60, process.env, 20)
const TOLERANCE = 1e-9

interface Complex {
  readonly re: number
  readonly im: number
}

// the members of a shown set 'x in {a, b}', split at the commas outside any bracket
const members = (symbolic: string): string[] => {
  const body = /^\w+ in \{(.*)\}$/.exec(symbolic)?.[1]
  assert.ok(body !== undefined, `not a solution set: ${symbolic}`)
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < body.length; i++) {
    if ('([{'.includes(body[i])) depth++
    else if (')]}'.includes(body[i])) depth--
    else if (body[i] === ',' && depth === 0) {
      parts.push(body.slice(start, i).trim())
      start = i + 1
    }
  }
  parts.push(body.slice(start).trim())
  return parts
}

// the number a shown root gives when typed back; a 1x1 matrix gives its sole element
const typedBack = (text: string, scope: Record<string, number> = {}): Complex => {
  let value: unknown = evaluate(text, scope)
  if (value !== null && typeof value === 'object' && 'toArray' in value) {
    const flat = (value as { toArray(): unknown[] }).toArray().flat()
    assert.equal(flat.length, 1, text)
    value = flat[0]
  }
  if (typeof value === 'number') return { re: value, im: 0 }
  const { re, im } = value as Complex
  assert.ok(typeof re === 'number' && typeof im === 'number', `${text} is not a number`)
  return { re, im }
}

const gap = (a: Complex, b: Complex) => Math.hypot(a.re - b.re, a.im - b.im)

const power = (z: Complex, n: number): Complex => {
  let result: Complex = { re: 1, im: 0 }
  for (let i = 0; i < n; i++)
    result = {
      re: result.re * z.re - result.im * z.im,
      im: result.re * z.im + result.im * z.re,
    }
  return result
}

const assertAllRoots = async (input: string, n: number, c: number) => {
  const { symbolic } = await calculate(input, {}, false)
  const texts = members(symbolic)
  assert.equal(texts.length, n, `${input} -> ${symbolic}`)
  const values = texts.map((text) => typedBack(text))
  values.forEach((value, i) => {
    assert.ok(
      gap(power(value, n), { re: c, im: 0 }) <= TOLERANCE * Math.abs(c),
      `${input}: ${texts[i]} is not a root of ${c}`,
    )
    values.slice(i + 1).forEach((other, j) => {
      assert.ok(gap(value, other) > 1e-6, `${input}: ${texts[i]} equals ${texts[i + 1 + j]}`)
    })
  })
}

const assertValues = async (input: string, expected: readonly Complex[]) => {
  const { symbolic } = await calculate(input, {}, false)
  const values = members(symbolic).map((text) => typedBack(text))
  assert.equal(values.length, expected.length, symbolic)
  for (const want of expected)
    assert.ok(
      values.some((got) => gap(got, want) <= TOLERANCE),
      `${input} -> ${symbolic} lacks ${want.re} + ${want.im}i`,
    )
}

test('x^3 = [-3] shows the three cube roots of -3', async () => {
  await assertValues('x^3 = [-3]', [
    { re: -(3 ** (1 / 3)), im: 0 },
    { re: 0.7211247851537, im: 1.2490247664834 },
    { re: 0.7211247851537, im: -1.2490247664834 },
  ])
})

test('sqrt(1) = pi + aa^3 shows the three cube roots of 1 - pi', async () => {
  await assertValues('sqrt(1) = pi + aa^3', [
    { re: -1.2889783497123, im: 0 },
    { re: 0.64448917485617, im: 1.116287995779 },
    { re: 0.64448917485617, im: -1.116287995779 },
  ])
})

// a negative right side: a literal, a 1x1 matrix, or symbolic as k - m*pi with k < 3m
const literal = fc.integer({ min: 1, max: 40 }).map((k) => ({ text: `-${k}`, c: -k }))
const matrix = fc.integer({ min: 1, max: 40 }).map((k) => ({ text: `[-${k}]`, c: -k }))
const symbolic = fc.integer({ min: 1, max: 4 }).chain((m) =>
  fc.integer({ min: 1, max: 3 * m }).map((k) => ({
    text: `${k}-${m}*pi`,
    c: k - m * Math.PI,
  })),
)

// a negative quotient over an irrational: (k - m*pi) over pi, e or 2+pi, k < 3m
const quotient = fc
  .integer({ min: 1, max: 4 })
  .chain((m) =>
    fc
      .tuple(
        fc.integer({ min: 1, max: 3 * m }),
        fc.constantFrom(
          ['pi', Math.PI] as const,
          ['e', Math.E] as const,
          ['(2+pi)', 2 + Math.PI] as const,
        ),
      )
      .map(([k, [name, d]]) => ({ text: `(${k}-${m}*pi)/${name}`, c: (k - m * Math.PI) / d })),
  )

test('x^n = c with a negative c shows n distinct nth roots of c', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 3, max: 7 }),
      fc.oneof(literal, matrix, symbolic, quotient),
      async (n, { text, c }) => await assertAllRoots(`x^${n} = ${text}`, n, c),
    ),
    {
      seed: SEED,
      numRuns: RUNS,
      examples: [
        [5, { text: '[-3]', c: -3 }],
        [5, { text: '1-1*pi', c: 1 - Math.PI }],
        [7, { text: '[-2]', c: -2 }],
      ],
    },
  )
})

test('forms that were already right stay right', async () => {
  await assertAllRoots('x^3 = -3', 3, -3)
  await assertAllRoots('x^3 = [3]', 3, 3)
  await assertAllRoots('x^3 = [-8]', 3, -8)
  await assertAllRoots('x^3 = -pi', 3, -Math.PI)
  await assertAllRoots('x^3 = 8', 3, 8)
  await assertAllRoots('x^4 = [16]', 4, 16)
  await assertAllRoots('x^5 = pi', 5, Math.PI)
})

const quotients: ReadonlyArray<readonly [string, number]> = [
  ['(2-pi)/pi', (2 - Math.PI) / Math.PI],
  ['(3-2*pi)/pi', (3 - 2 * Math.PI) / Math.PI],
  ['(1-pi)/e', (1 - Math.PI) / Math.E],
  ['(1-pi)/(2+pi)', (1 - Math.PI) / (2 + Math.PI)],
  ['(1-sqrt(2))/pi', (1 - Math.SQRT2) / Math.PI],
  ['[(2-pi)/pi]', (2 - Math.PI) / Math.PI],
  // a function call has no sign to move into its argument
  ['sin(4)/pi', Math.sin(4) / Math.PI],
  ['cos(3)/pi', Math.cos(3) / Math.PI],
  ['cos(3)/e', Math.cos(3) / Math.E],
  ['sin(4)/(1+pi)', Math.sin(4) / (1 + Math.PI)],
]

for (const [text, c] of quotients)
  test(`x^n = ${text} shows n distinct nth roots for odd n`, async () => {
    for (const n of [3, 5, 7]) await assertAllRoots(`x^${n} = ${text}`, n, c)
  })

// Compute Engine writes these radicands as a fractional power of a negative base
const powers: ReadonlyArray<readonly [number, string, number]> = [
  [5, '(1-pi)^3', (1 - Math.PI) ** 3],
  [3, '(1-pi)^5', (1 - Math.PI) ** 5],
  [7, '(1-pi)^3', (1 - Math.PI) ** 3],
  [7, '(1-pi)^5', (1 - Math.PI) ** 5],
  [5, '[(1-pi)^3]', (1 - Math.PI) ** 3],
  // an even power: the real root is positive
  [3, '(1-pi)^2', (1 - Math.PI) ** 2],
]

for (const [n, text, c] of powers)
  test(`x^${n} = ${text} shows ${n} distinct nth roots`, async () => {
    await assertAllRoots(`x^${n} = ${text}`, n, c)
  })

// outside solve a power of a negative base keeps the principal value math.js gives the typed input
const assertKeepsValue = async (input: string, expected: string) => {
  const { symbolic } = await calculate(input, {}, false)
  const got = typedBack(symbolic, { x: 1 })
  const want = typedBack(expected, { x: 1 })
  assert.ok(
    gap(got, want) <= TOLERANCE * Math.max(1, Math.hypot(want.re, want.im)),
    `${input} -> ${symbolic} is ${got.re} + ${got.im}i, not ${want.re} + ${want.im}i`,
  )
}

// each command with the value its result has to keep
const commands: ReadonlyArray<(a: string) => readonly [string, string]> = [
  (a) => [`diff(x*${a}, x)`, a],
  (a) => [`expand((x+1)*${a})`, `(x+1)*${a}`],
  (a) => [`factor(x*${a}+${a})`, `x*${a}+${a}`],
]

const elsewhere: ReadonlyArray<readonly [string, string]> = [
  commands[0]('(-3)^(1/3)'),
  commands[0]('(1-pi)^(2/3)'),
  ['diff(x^2*(1-pi)^(1/3), x)', '2*x*(1-pi)^(1/3)'],
  commands[1]('(1-pi)^(1/3)'),
  commands[2]('(1-pi)^(1/3)'),
]

for (const [input, expected] of elsewhere)
  test(`${input} keeps the principal root`, async () => {
    await assertKeepsValue(input, expected)
  })

test('diff, expand and factor keep the principal value of a power of a negative base', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(...commands),
      fc
        .integer({ min: 1, max: 4 })
        .chain((m) => fc.integer({ min: 1, max: 3 * m }).map((k) => `(${k}-${m}*pi)`)),
      fc.constantFrom('(1/3)', '(2/3)', '(1/5)', '(3/5)'),
      async (command, base, exponent) => await assertKeepsValue(...command(`${base}^${exponent}`)),
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

// math.js names Compute Engine does not know, with the value each call has
const mathjsCalls: ReadonlyArray<readonly [string, number]> = [
  ['cbrt(2)', Math.cbrt(2)],
  ['nthRoot(2)', Math.SQRT2],
  ['nthRoot(2,3)', Math.cbrt(2)],
  ['log2(5)', Math.log2(5)],
  ['log2(2)', 1],
  ['erf(2)', 0.9953222650189527],
  ['gamma(2)', 1],
  ['expm1(2)', Math.expm1(2)],
  ['atan2(2,3)', Math.atan2(2, 3)],
  ['cube(2)', 8],
  ['zeta(2)', Math.PI ** 2 / 6],
]

// every way the negative right side is written around the call
const around: ReadonlyArray<(call: string, value: number) => readonly [string, number]> = [
  (f, v) => [`-${f}`, -v],
  (f, v) => [`[-${f}]`, -v],
  (f, v) => [`-${f}*pi`, -v * Math.PI],
  (f, v) => [`-${f}/pi`, -v / Math.PI],
]

// the space is small, so every function, odd n and form is checked rather than sampled
for (const [call, value] of mathjsCalls)
  test(`x^n = -${call} shows n distinct nth roots for odd n`, async () => {
    for (const n of [3, 5, 7])
      for (const form of around) {
        const [text, c] = form(call, value)
        await assertAllRoots(`x^${n} = ${text}`, n, c)
      }
  })

test('a negative difference with a math.js call shows every root', async () => {
  await assertAllRoots('x^3 = 1-cbrt(5)', 3, 1 - Math.cbrt(5))
})

// calls that are negative as typed, with no minus in front of them
const negativeCalls: readonly string[] = [
  'cbrt(-2)',
  'nthRoot(-2,3)',
  'log2(0.3)',
  'erf(-0.5)',
  'gamma(-0.5)',
  'expm1(-1)',
  'atan2(-1,1)',
  'cube(-2)',
  'zeta(-1.5)',
]

// products and quotients of math.js calls with other factors, all negative
const products: readonly string[] = [
  'sin(4)*cbrt(2)',
  'sin(4)*gamma(3)/pi',
  '-cbrt(2)*1.5',
  '-1.5*erf(2)',
]

for (const side of [...negativeCalls, ...products])
  test(`x^n = ${side} shows n distinct nth roots for odd n`, async () => {
    const c = typedBack(side).re
    assert.ok(c < 0, side)
    for (const n of [3, 5, 7]) await assertAllRoots(`x^${n} = ${side}`, n, c)
  })

// math.js reads these as real, so a result must not turn them into the principal root
test('diff, expand and factor never turn a real odd root into a complex one', async () => {
  for (const command of commands)
    for (const call of ['cbrt(-2)', 'nthRoot(-2,3)'])
      try {
        await assertKeepsValue(...command(call))
      } catch (error) {
        assert.match((error as Error).message, /^Can't /)
      }
})

// these commands may refuse a name they do not know, but what they do show keeps the value
test('diff, expand and factor keep the principal value with a math.js call', async () => {
  for (const command of commands)
    for (const [call] of mathjsCalls)
      try {
        await assertKeepsValue(...command(`(-${call})^(1/3)`))
      } catch (error) {
        assert.match((error as Error).message, /^Can't /)
      }
})

// negative sin and cos right sides: each shown root typed back into the calculator, not only math.js
const trigSides: ReadonlyArray<readonly [number, string, number, ('rad' | 'deg')?]> = [
  [3, 'sin(10/9*pi)', Math.sin((10 / 9) * Math.PI)],
  [3, 'cos(5/9*pi)', Math.cos((5 / 9) * Math.PI)],
  [3, 'sin(8/7*pi)', Math.sin((8 / 7) * Math.PI)],
  [3, '2*sin(10/9*pi)', 2 * Math.sin((10 / 9) * Math.PI)],
  [5, 'sin(4)', Math.sin(4)],
  [5, 'cos(5/9*pi)', Math.cos((5 / 9) * Math.PI)],
  [3, 'sin(200)', Math.sin((200 * Math.PI) / 180), 'deg'],
  [3, 'cos(100)', Math.cos((100 * Math.PI) / 180), 'deg'],
  [3, 'cos(100)*pi', Math.cos((100 * Math.PI) / 180) * Math.PI, 'deg'],
]

for (const [n, side, c, angle = 'rad'] of trigSides)
  test(`x^${n} = ${side} (${angle}) shows roots the calculator reads back`, async () => {
    const input = `x^${n} = ${side}`
    const { symbolic } = await calculate(input, {}, false, angle)
    const texts = members(symbolic)
    assert.equal(texts.length, n, `${input} -> ${symbolic}`)
    const values = await Promise.all(
      texts.map(async (text) => typedBack((await calculate(text, {}, false, angle)).numeric)),
    )
    values.forEach((value, i) => {
      assert.ok(
        gap(power(value, n), { re: c, im: 0 }) <= TOLERANCE,
        `${input}: ${texts[i]} is not a root of ${c}`,
      )
      for (const other of values.slice(i + 1))
        assert.ok(gap(value, other) > 1e-6, `${input}: ${texts[i]} is shown twice`)
    })
  })

// values past 2^53, which Compute Engine gives as a number object
for (const side of ['-gamma(20)', 'gamma(20)', '[-gamma(20)]', '-gamma(25)/pi', '-zeta(30)'])
  test(`x^3 = ${side} shows roots that can be typed back`, async () => {
    const c = typedBack(side).re
    await assertAllRoots(`x^3 = ${side}`, 3, c)
  })

// math.js gives no finite number for these calls, so they must never turn into a value: solving
// refuses them, or echoes them unevaluated after some earlier inputs (sum-afi)
for (const side of ['nthRoot(-2,2.5)', 'nthRoot(-2,5/2)', 'nthRoot(-2,1.5)', 'gamma(200)'])
  test(`x+1 = ${side} gives no value for the call`, async () => {
    let shown: string
    try {
      shown = (await calculate(`x+1 = ${side}`, {}, false)).symbolic
    } catch (error) {
      assert.match((error as Error).message, /^Can't /)
      return
    }
    assert.equal(shown.replaceAll(' ', ''), `x=-1+${side}`)
  })

// a parameter leaves the branch of one root open, so none of the set may be rewritten to the real root
for (const input of ['x^3=-2a', 'a*x^3=-2', 'x^3+3a=0', 'a*x^5=-3', 'x^3=-3a^2', 'a^2*x^3+4=0'])
  test(`solve(${input}, x) shows distinct roots for a positive parameter`, async () => {
    const { symbolic } = await calculate(`solve(${input}, x)`, {}, false)
    const values = members(symbolic).map((text) => typedBack(text, { a: 2 }))
    values.forEach((value, i) => {
      for (const other of values.slice(i + 1))
        assert.ok(gap(value, other) > 1e-6, `${input}: ${symbolic}`)
    })
  })

test('a large whole root has no trailing .0', async () => {
  assert.equal(
    (await calculate('x^2 = 1e20', {}, false)).symbolic,
    'x in {10000000000, -10000000000}',
  )
})

// a subtree walked twice at each depth takes seconds here, against milliseconds when walked once
test('translating deeply nested calls walks each of them once', () => {
  const node = parse(`${'sin('.repeat(20)}1${')'.repeat(20)}`)
  const start = performance.now()
  toSolverMathJson(node)
  assert.ok(performance.now() - start < 1000)
})
