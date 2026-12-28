import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  calculate,
  endsStatement,
  locate,
  ownedNames,
  restore,
  splitStatements,
  typesetInput,
  withAns,
} from '../src/engine.ts'
import { radianCallsText } from '../src/degrees.ts'
import { evaluate, formatValue, numberText } from '../src/math.ts'
import { parsesTex } from '../src/tex.ts'

test('definitions are stored and used by later input', async () => {
  const { define } = await calculate('x = 2+4', {})
  assert.deepEqual(define, { name: 'x', expr: '2 + 4' })
  const r = await calculate('x*2', { x: '2 + 4' })
  assert.equal(r.numeric, '12')
  assert.equal(r.symbolic, '12')
})

test('equations are checked or solved, either way round', async () => {
  assert.equal((await calculate('2+4 = x', {})).symbolic, 'x = 6')
  assert.equal((await calculate('x = 2+4', { x: '1' })).define?.expr, '2 + 4')
  assert.equal((await calculate('x^2 = 4', {})).symbolic, 'x in {2, -2}')
  assert.equal((await calculate('2+4 = 6', {})).symbolic, 'true')
  assert.equal((await calculate('2+4 = 7', {})).symbolic, 'false')
})

test('single solutions are stored only when asked', async () => {
  assert.equal((await calculate('x+2 = 4', {})).define, undefined)
  assert.deepEqual((await calculate('x+2 = 4', {}, true)).define, { name: 'x', expr: '2' })
  assert.equal((await calculate('x^2 = 4', {}, true)).define, undefined)
})

test('results say what kind of input they were', async () => {
  assert.equal((await calculate('2+4', {})).kind, 'expr')
  assert.equal((await calculate('x = 1', {})).kind, 'def')
  assert.equal((await calculate('x+2 = 4', {})).kind, 'eq')
  assert.equal((await calculate('2+4 = 6', {})).kind, 'eq')
})

test('plain expressions still simplify', async () => {
  assert.equal((await calculate('2x + x', {})).symbolic, '3x')
})

test('errors carry a hint at what was meant', async () => {
  await assert.rejects(
    async () => await calculate('a=3, b=4', {}),
    (e: { hint?: string }) => e.hint?.includes('"a=3; b=4"') ?? false,
  )
})

test('unsolvable equations explain that they cannot be solved', async () => {
  await assert.rejects(
    async () => await calculate('cos(x) = x', {}),
    (e: Error & { hint?: string }) =>
      /Can't solve for x/.test(e.message) && /can't be solved/.test(e.hint ?? ''),
  )
})

test('bad input throws', async () => {
  await assert.rejects(async () => await calculate('x = x+1', {}), /itself/)
  await assert.rejects(async () => await calculate('x+y = 1', {}), /several unknowns/)
  await assert.rejects(async () => await calculate('a = b = c', {}), /Only one/)
})

test('statements split on ; and newline, not inside brackets', () => {
  assert.deepEqual(splitStatements('x = 1; y = [1,2;3,4]\nz = 3\n\n'), [
    'x = 1',
    'y = [1,2;3,4]',
    'z = 3',
  ])
})

test('syntax errors point at the failing position', async () => {
  const err = async (input: string) => {
    try {
      await calculate(input, {})
    } catch (e) {
      return e as Error & { pos?: number }
    }
    throw new Error('expected an error')
  }
  const e = await err('(x+4')
  assert.equal(e.pos, 4)
  assert.equal(e.message, 'Parenthesis ) expected')
  assert.deepEqual(locate('(x+4', 4), { before: '(x+4', at: '\u00a0', after: '', col: 4, rest: '' })
  assert.equal((await err('y = (2+')).pos, 7) // offset into the right-hand side
  assert.deepEqual(locate('a\n(b\nc', 3), { before: 'a\n(', at: 'b', after: '', col: 1, rest: 'c' })
})

test('restore keeps good saved state and drops malformed parts', async () => {
  const good = await calculate('2+4', {})
  const entry = { input: '2+4', ...good }
  assert.deepEqual(restore({ version: 2, history: [entry], vars: { x: '2 + 4' } }), {
    history: [entry],
    vars: { x: '2 + 4' },
    migrated: false,
  })
  const bad = restore({
    history: [entry, { input: 1 }, null, 'x'],
    vars: { x: '2 + 4', y: '(1+', z: 5 },
  })
  assert.deepEqual(bad, { history: [entry], vars: { x: '2 + 4' }, migrated: true })
  const located = { ...entry, error: 'oops', where: locate('(x+4', 4) }
  assert.deepEqual(restore({ history: [located] }).history, [located])
  assert.deepEqual(restore({ history: [{ ...located, where: { col: 'x' } }] }).history, [])
  assert.deepEqual(restore({ history: [{ ...entry, kind: 'bogus' }] }).history, [])
  assert.deepEqual(restore(null), { history: [], vars: {}, migrated: false })
  assert.deepEqual(restore({ history: 'x', vars: [] }), { history: [], vars: {}, migrated: true })
})

test('an empty side of "=" is an error, not a definition or equation', async () => {
  for (const input of ['x =', '= 5', '=', 'x = ', ' = ']) {
    await assert.rejects(
      async () => await calculate(input, {}),
      (e: Error & { hint?: string }) => /Nothing on one side/.test(e.message) && !!e.hint,
      input,
    )
  }
})

test('a dangling operator is a syntax error', async () => {
  await assert.rejects(async () => await calculate('2 +', {}), /Unexpected end/)
})

test('unsolvable equations carry a hint', async () => {
  for (const input of ['cos(x) = x', 'x + 1 = x + 1']) {
    await assert.rejects(
      async () => await calculate(input, {}),
      (e: Error & { hint?: string }) => !!e.hint,
      input,
    )
  }
})

test('a definition is stored with its variables substituted', async () => {
  const r = await calculate('x = y + 1', { y: '2' })
  assert.deepEqual(r.define, { name: 'x', expr: '2 + 1' }) // so deleting y later can't break x
})

test('functions are defined, stored and called', async () => {
  const def = await calculate('f(x) = x^2', {})
  assert.equal(def.kind, 'def')
  assert.equal(def.define?.name, 'f')
  const vars = { f: def.define!.expr }
  const r = await calculate('f(3)', vars)
  assert.equal(r.numeric, '9')
  assert.equal(r.symbolic, '9')
  assert.equal((await calculate('f(y+1)', vars)).symbolic, '(y + 1)^2')
})

test('functions can use variables, other functions and several parameters', async () => {
  const f = (await calculate('f(x) = x^2', {})).define!.expr
  const a = (await calculate('a = 3', {})).define!.expr
  const g = (await calculate('g(x, y) = f(x) + y*a', { f, a })).define!
  assert.equal((await calculate('g(2, 5)', { f, a, g: g.expr })).numeric, '19')
})

test('function calls check arity; recursion is a hinted error', async () => {
  const f = (await calculate('f(x) = x', {})).define!.expr
  await assert.rejects(async () => await calculate('f(1, 2)', { f }), /takes 1 argument, got 2/)
  await assert.rejects(
    async () => await calculate('f(x) = f(x-1)', {}),
    (e: Error & { hint?: string }) => /itself/.test(e.message) && !!e.hint,
  )
})

const refusedValue = async (input: string, vars: Record<string, string>) => {
  try {
    await calculate(input, vars)
  } catch (e) {
    return e as Error & { hint?: string }
  }
  assert.fail(`${input} should throw`)
}

test('a function used as a value is refused, with the call to write', async () => {
  const vars = { f: 'f(x) = x^2' }
  for (const input of ['a/f', 'f+1', 'f*f', 'k = f+1', 'f+1=3', 'g(x) = f+x']) {
    const error = await refusedValue(input, vars)
    assert.match(error.message, /^f is a function, not a value$/, input)
    assert.match(error.hint ?? '', /f\(x\)/, input)
  }
})

test('a bare function name is shown, and its calls still work', async () => {
  const vars = { f: 'f(x) = x^2' }
  await assert.doesNotReject(async () => await calculate('f', vars))
  assert.equal((await calculate('f(2)', vars)).numeric, '4')
})

test('a parameter named like a function shadows it in a function body', async () => {
  assert.equal((await calculate('g(f) = f + 1', { f: 'f(x) = x^2' })).kind, 'def')
})

test('math.js functions that take a function still take a user function', async () => {
  const vars = { f: 'f(x) = x^2' }
  for (const input of ['map([1, 2], f)', 'filter([1, 2], f)', 'sort([2, 1], f)'])
    await assert.doesNotReject(async () => await calculate(input, vars), input)
})

test('a unit name passed as the callback of map is the math.js function, not a unit', async () => {
  assert.equal((await calculate('map([0, 0], sec)', {})).numeric, '[1, 1]')
})

test('a function is passed only in the callback position of map, filter, sort, forEach, mapSlices', async () => {
  const vars = { f: 'f(x) = x^2', g: 'g(x) = x+1' }
  for (const input of ['sort(f)', 'map(f, g)', 'map(g, f)', 'sort(f, [1])'])
    assert.match(
      (await refusedValue(input, vars)).message,
      /^[fg] is a function, not a value$/,
      input,
    )
  await assert.doesNotReject(async () => await calculate('mapSlices([1, 2], 1, f)', vars))
})

test('a CAS command still refuses a function passed to math.js', async () => {
  const error = await refusedValue('integrate(map([1, 2], f), x)', { f: 'f(x) = x^2' })
  assert.equal(error.message, 'f is a function, not a value')
  assert.equal(error.hint, 'Call it with an argument, e.g. integrate(f(x)).')
})

test('a function used as a value is refused where a defined name expands to it', async () => {
  const vars = { f: 'f(x) = x^2', k: 'f + 1', h: 'h(x) = f + x' }
  for (const input of ['k*2', 'h(2)', 'k+0 = 3', 'diff(k*2, x)'])
    assert.match((await refusedValue(input, vars)).message, /^f is a function, not a value$/, input)
})

test('solving for a function name stores nothing over the function', async () => {
  // a callback can make the function the unknown; the solve fails and the function stays
  await assert.rejects(
    async () => await calculate('map([1, 2], f) = 3', { f: 'f(x) = x^2' }, true),
    /Can't solve for f/,
  )
})

test('a bare function name is not an answer, so ans keeps the last value', async () => {
  assert.equal((await calculate('f', { f: 'f(x) = x^2' })).ans, undefined)
  assert.equal((await calculate('(f)', { f: 'f(x) = x^2' })).ans, undefined)
})

test('a constant name keeps ans when a user function has the same name', async () => {
  const { ans } = await calculate('pi', { pi: 'pi(x) = x^2' })
  assert.ok(ans !== undefined)
  assert.equal(Number(evaluate(ans)), Math.PI)
})

test('a unit name keeps ans when a user function has the same name', async () => {
  const { ans } = await calculate('cm', { cm: 'cm(x) = x*2' })
  assert.ok(ans !== undefined)
  assert.equal(
    (await calculate('ans', withAns({}, ans))).numeric,
    (await calculate('cm', {})).numeric,
  )
})

test('parentheses around a bare function name read as the bare name', async () => {
  const vars = { f: 'f(x) = x^2' }
  await assert.doesNotReject(async () => await calculate('(f)', vars))
  assert.equal((await calculate('f(2)', vars)).numeric, '4')
})

test('a unit or constant with a value is not blocked by a function of its name', async () => {
  const vars = { cm: 'cm(x) = x*2', kg: 'kg(x) = x*2' }
  assert.equal((await calculate('3 cm', vars)).numeric, '3 cm')
  await assert.doesNotReject(async () => await calculate('5 km to cm', vars))
  await assert.doesNotReject(async () => await calculate('2 kg', vars))
})

test('the hint for a function used as a value shows its full head', async () => {
  const error = await refusedValue('f+1', { f: 'f(x, y) = x*y' })
  assert.equal(error.hint, 'Call it with an argument, e.g. f(x, y).')
})

test('restore keeps stored functions', () => {
  assert.deepEqual(restore({ history: [], vars: { f: 'f(x) = x ^ 2' } }).vars, {
    f: 'f(x) = x ^ 2',
  })
})

test('several roots are listed as a set, one per root', async () => {
  const two = await calculate('x^2 = 4', {})
  assert.equal(two.symbolic, 'x in {2, -2}')
  assert.equal(two.symbolicTex, 'x \\in \\{ 2,\\ -2 \\}')
  assert.equal((await calculate('x^3 = x', {})).symbolicTex, 'x \\in \\{ -1,\\ 0,\\ 1 \\}')
})

test('a single root is shown as an assignment', async () => {
  assert.equal((await calculate('x+2 = 4', {})).symbolicTex, 'x = 2')
  assert.equal((await calculate('x^2 = 0', {})).symbolicTex, 'x = 0')
})

test('endsStatement is true when the text ends with ; or a newline', () => {
  assert.equal(endsStatement(';'), true)
  assert.equal(endsStatement('a;'), true)
  assert.equal(endsStatement('a; '), true)
  assert.equal(endsStatement('a\n'), true)
  assert.equal(endsStatement('a \n '), true)
})

test('endsStatement is false otherwise', () => {
  assert.equal(endsStatement(''), false)
  assert.equal(endsStatement(' '), false)
  assert.equal(endsStatement('a'), false)
  assert.equal(endsStatement('a;b'), false)
})

test('unit conversions give the value in the target unit', async () => {
  assert.equal((await calculate('2 @h to min', {})).numeric, '120 min')
  assert.equal((await calculate('100 degC to degF', {})).numeric, '212 degF')
  assert.ok((await calculate('5 kg in lb', {})).numeric.endsWith(' lb'))
})

test('unit results are symbolic too and keep their units whole', async () => {
  const r = await calculate('5 km/@h in @m/@s', {})
  assert.equal(r.numeric, '1.3888888888889 @m / @s')
  assert.equal(r.symbolic, '1.3888888888889 @m / @s')
  assert.ok(!r.symbolic.includes('*'), r.symbolic)
  assert.ok(r.symbolicTex.includes('\\mathrm{m}'), r.symbolicTex)
})

test('units multiply, divide and add like physical quantities', async () => {
  assert.equal((await calculate('5 km / 2 @m', {})).numeric, '2500')
  assert.equal((await calculate('2 @m * 3 @m', {})).numeric, '6 @m^2')
  assert.equal((await calculate('5 km + 3 @m', {})).numeric, '5.003 km')
})

test('mixing units of different dimensions is an error with a hint', async () => {
  await assert.rejects(
    async () => await calculate('5 km + 3 @s', {}),
    (e: Error & { hint?: string }) =>
      /Units do not match/.test(e.message) && /same thing/.test(e.hint ?? ''),
  )
  await assert.rejects(async () => await calculate('5 kg in @m', {}), /Units do not match/)
})

test('a variable holding a quantity keeps its unit', async () => {
  assert.deepEqual((await calculate('x = 5 km', {})).define, { name: 'x', expr: '5 km' })
  assert.equal((await calculate('x + 300 @m', { x: '5 km' })).numeric, '5.3 km')
})

test('an equation between equal quantities is true', async () => {
  assert.equal((await calculate('5 km = 5000 @m', {})).symbolic, 'true')
})

test('a unit whose name is also a function converts as a unit', async () => {
  assert.equal((await calculate('5 min to @s', {})).numeric, '300 @s')
  assert.equal((await calculate('60 km/@h in km/min', {})).numeric, '1 km / min')
})

test('nested and stored conversions chain', async () => {
  assert.equal((await calculate('(2 @h to min) to @s', {})).numeric, '7200 @s')
  assert.equal((await calculate('x to @s', { x: '2 @h to min' })).numeric, '7200 @s')
})

test('a conversion cannot be stored as a definition', async () => {
  await assert.rejects(async () => await calculate('a = 5 @m to 2', {}))
  assert.equal((await calculate('2 @h to min', {})).numeric, '120 min')
})

test('a function named like a unit still calls the function', async () => {
  assert.equal((await calculate('min(2, 3)', {})).numeric, '2')
})

test('a free variable next to a unit has no numeric value and does not throw', async () => {
  const r = await calculate('x * 5 km', {})
  assert.equal(r.numeric, '')
  assert.equal(r.symbolic, 'x * 5 km')
  assert.equal(r.symbolicTex, 'x\\cdot5\\,\\mathrm{km}')
})

test('a substituted variable next to a unit renders without parentheses', async () => {
  const r = await calculate('x * y km', { y: '3' })
  assert.equal(r.numeric, '')
  assert.equal(r.symbolic, 'x * 3 km')
  assert.equal(r.symbolicTex, 'x\\cdot3\\,\\mathrm{km}')
})

test('an implicit product keeps the brackets around a substituted factor', async () => {
  const r = await calculate('2x km y', { x: '3' })
  assert.equal(r.symbolicTex.replace(/\s/g, ''), '2\\left(3\\right)\\,\\mathrm{km}\\,y')
})

test('a divisor that is an implicit product keeps its brackets in the echo', async () => {
  const r = await calculate('x / 1 / (2 @m)', {})
  assert.equal(r.symbolic, 'x / 1 / (2 @m)')
  assert.equal((await calculate(r.symbolic, {})).symbolic, r.symbolic)
})

test('a lone implicit product echoes without brackets', async () => {
  assert.equal((await calculate('2 @m + aa', {})).symbolic, '2 @m + aa')
})

test('a sum inside a sum keeps its brackets in the echo, so it reads back as typed', async () => {
  const r = await calculate('(1 @m)^2 + (1 @m + aa)', {})
  assert.equal(r.symbolic, '(1 @m) ^ 2 + (1 @m + aa)')
  assert.ok(parsesTex(r.symbolicTex), r.symbolicTex)
  assert.equal((await calculate(r.symbolic, {})).symbolic, r.symbolic)
})

// brackets the input has are echoed as typed wherever math.js's text reads back with the same grouping
test('an echo keeps the brackets as typed', async () => {
  const echoes: [string, string][] = [
    ['2 (-x) @m', '2 (-x) @m'],
    ['(1 @m)^2 + (1 @m - aa)', '(1 @m) ^ 2 + (1 @m - aa)'],
    ['(x^y) (z+@m)', '(x ^ y) (z + @m)'],
    ['(-x) (y+@m)', '(-x) (y + @m)'],
    ['(x) ((y+@m)^2)', '(x) ((y + @m) ^ 2)'],
    ['(x) ([y,1])', '(x) ([y, 1])'],
    ['(x cm to @m) + (1 @m + aa)', '(x cm to @m) + (1 @m + aa)'],
    ['(x > x) > (cm - 1)', '(x > x) > (cm - 1)'],
  ]
  for (const [input, symbolic] of echoes)
    assert.equal((await calculate(input, {})).symbolic, symbolic, input)
})

test('an echo adds no brackets where the input has none and the text reads back', async () => {
  for (const input of ['x / 2 @m', '2 / yy @m', 'cm x!', '2 @m'])
    assert.equal((await calculate(input, {})).symbolic, input, input)
})

test('a name before a number in a product is echoed with * so it does not read as a call', async () => {
  const r = await calculate('aa 75 @m', {})
  assert.equal(r.symbolic, 'aa * 75 * @m')
  assert.equal((await calculate(r.symbolic, {})).symbolic, r.symbolic)
})

test('a product nested on the right is bracketed in the echo so it keeps its grouping', async () => {
  const r = await calculate('2 * yy 98 @m', {})
  assert.equal(r.symbolic, '2 * (yy * 98 * @m)')
  assert.equal((await calculate(r.symbolic, {})).symbolic, r.symbolic)
})

test('the tex of an echo groups as its text does', async () => {
  const tex = async (input: string) => (await calculate(input, {})).symbolicTex.replace(/\s/g, '')
  assert.equal(
    await tex('(x) (y cm to @m)'),
    '\\left(x\\right)\\,\\left(y\\,\\mathrm{cm}\\rightarrow\\mathrm{m}\\right)',
  )
  assert.equal(
    await tex('(x cm to @m) + (1 @m + aa)'),
    '\\left(x\\,\\mathrm{cm}\\rightarrow\\mathrm{m}\\right)+\\left(1\\,\\mathrm{m}+\\mathit{aa}\\right)',
  )
  assert.equal(await tex('2 (-x) @m'), '2\\left(-x\\right)\\,\\mathrm{m}')
})

test('a stored root is a text math.js evaluates to the root, since later input is computed there', async () => {
  const r = await calculate('x+2 = log(3)', {}, true)
  assert.equal(r.define?.name, 'x')
  assert.ok(Math.abs(Number(evaluate(r.define?.expr ?? '')) - (Math.log(3) - 2)) < 1e-12)
})

test('periodic equations never store one root as the whole solution set', async () => {
  assert.equal((await calculate('tan(x) = 1', {}, true)).define, undefined)
  assert.equal((await calculate('1 = tan(x)', {}, true)).define, undefined)
  assert.equal((await calculate('tan(x) = 1', {}, true)).symbolic, 'x = 1/4 * pi')
})

test('a name the symbolic engine reserves is rejected with a hint', async () => {
  await assert.rejects(
    async () => await calculate('Pi + Pi', {}),
    (e: Error & { hint?: string }) => /reserved/.test(e.message) && /pi_1/.test(e.hint ?? ''),
  )
})

test('ordinary names and the math.js constant pi are unaffected by reserved names', async () => {
  assert.equal((await calculate('x + x', {})).symbolic, '2x')
  assert.ok((await calculate('pi + pi', {})).numeric.startsWith('6.28'))
})

test('CE operator names stay free variables', async () => {
  await assert.doesNotReject(async () => await calculate('Sum + 1', {}))
  assert.equal((await calculate('D + D', {})).symbolic, '2D')
})

test('a root that leaves either side undefined is not a solution', async () => {
  await assert.rejects(async () => await calculate('(x-2)/(x-2) = x-1', {}), /Can't solve for x/)
  await assert.rejects(
    async () => await calculate('(x-2)/(x-2) = x-1', {}, true),
    /Can't solve for x/,
  )
})

test('an irrational root is still a solution and can be stored', async () => {
  assert.equal((await calculate('x^2 = 2', {})).symbolic, 'x in {sqrt(2), -sqrt(2)}')
  assert.deepEqual((await calculate('x + sqrt(2) = 3', {}, true)).define, {
    name: 'x',
    expr: '3 - (sqrt(2))',
  })
})

test('a complex root is still a solution', async () => {
  assert.equal((await calculate('x^2 = -4', {})).symbolic, 'x in {2i, -2i}')
})

test('a solution set typed back as shown gives the same set', async () => {
  for (const input of ['x^2 = 4', 'x^2 = 2', 'x^2 = -4', 'x^3+x = 1e8', 'x^3-3x+1 = 0']) {
    const { symbolic } = await calculate(input, {})
    assert.equal((await calculate(symbolic, {})).symbolic, symbolic, input)
  }
})

test('a typed solution set is shown as a set, with nothing stored', async () => {
  const set = await calculate('x in {2, -2}', {}, true)
  assert.equal(set.kind, 'eq')
  assert.equal(set.numeric, '')
  assert.equal(set.symbolic, 'x in {2, -2}')
  assert.equal(set.symbolicTex, 'x \\in \\{ 2,\\ -2 \\}')
  assert.equal(set.define, undefined)
  assert.equal(set.ans, undefined)
})

test('the values of a typed solution set are evaluated, with variables expanded', async () => {
  assert.equal((await calculate('x in {1+1, 3}', {})).symbolic, 'x in {2, 3}')
  assert.equal((await calculate('x in {total, 3}', { total: '2*5' })).symbolic, 'x in {10, 3}')
})

test('a matrix solution set keeps its exact cells, as the solver wrote them', async () => {
  assert.equal(
    (await calculate('x^2 = [2, 3; 5, 7]', {})).symbolic,
    'x in {[[sqrt(2), sqrt(3)], [sqrt(5), sqrt(7)]], [[-sqrt(2), -sqrt(3)], [-sqrt(5), -sqrt(7)]]}',
  )
  assert.equal(
    (await calculate('x in {[[sqrt(2), sqrt(3)], [sqrt(5), sqrt(7)]]}', {})).symbolic,
    'x in {[[sqrt(2), sqrt(3)], [sqrt(5), sqrt(7)]]}',
  )
  const solved = await calculate('x^2 = [2, 3; 5, 7]', {})
  assert.equal((await calculate(solved.symbolic, {})).symbolicTex, solved.symbolicTex)
})

test('a vector or a variable holding a matrix in a solution set keeps its exact cells', async () => {
  assert.equal((await calculate('x in {[sqrt(2), 1]}', {})).symbolic, 'x in {[sqrt(2), 1]}')
  assert.equal(
    (await calculate('x in {A}', { A: '[1, sqrt(2); 3, 4]' })).symbolic,
    'x in {[[1, sqrt(2)], [3, 4]]}',
  )
})

test('a matrix solution set keeps the cells that have units or complex values', async () => {
  assert.equal((await calculate('x in {[2i, 1 + i]}', {})).symbolic, 'x in {[2i, 1 + i]}')
  assert.equal((await calculate('x in {[2 @m, 3]}', {})).symbolic, 'x in {[2 @m, 3]}')
  assert.equal((await calculate('x in {[2 cm, 3 kg]}', {})).symbolic, 'x in {[2 cm, 3 kg]}')
})

test('a set value whose cells do not each read back as a scalar is shown as a whole, as before', async () => {
  assert.equal((await calculate('x in {[1:3]}', {})).symbolic, 'x in {[[1, 2, 3]]}')
  assert.equal((await calculate('x in {[1 == 1, 2]}', {})).symbolic, 'x in {[true, 2]}')
  assert.equal((await calculate('x in {[2>1?3:4]}', {})).symbolic, 'x in {[3]}')
  assert.equal((await calculate('x in {[true, 1]}', {})).symbolic, 'x in {[true, 1]}')
  assert.equal((await calculate('x in {["a", 1]}', {})).symbolic, 'x in {["a", 1]}')
  assert.equal((await calculate('x in {[1/0, 1]}', {})).symbolic, 'x in {[Infinity, 1]}')
  assert.equal((await calculate('x in {[0/0, 1]}', {})).symbolic, 'x in {[NaN, 1]}')
  assert.equal((await calculate('x in {[1/0]}', {})).symbolic, 'x in {[Infinity]}')
})

test('a degree matrix solution set whose cell is a pole is shown as a whole, as before', async () => {
  assert.equal(
    (await calculate('x in {[tan(90), 1]}', {}, false, 'deg')).symbolic,
    'x in {[1.6331239353195e+16, 1]}',
  )
})

test('a plain matrix outside a solution set is still shown with decimals', async () => {
  assert.equal((await calculate('[sqrt(2), 3]', {})).symbolic, '[1.4142135623731, 3]')
})

test('a typed solution set reads back for roots that are irrational, complex or in degrees', async () => {
  assert.equal(
    (await calculate('x in {sqrt(2), -sqrt(2)}', {})).symbolic,
    'x in {sqrt(2), -sqrt(2)}',
  )
  assert.equal((await calculate('x in {2i, -2i}', {})).symbolic, 'x in {2i, -2i}')
  assert.equal(
    (await calculate('x in {464.15816521638, -232.07908260819 + 401.97400631481i}', {})).symbolic,
    'x in {464.15816521638, -232.07908260819 + 401.97400631481i}',
  )
  assert.equal((await calculate('x in {30, 150}', {}, false, 'deg')).symbolic, 'x in {30, 150}')
})

test('an empty solution set is refused with a hint', async () => {
  await assert.rejects(
    async () => await calculate('x in {}', {}),
    (e: Error & { hint?: string }) => /Empty solution set/.test(e.message) && !!e.hint,
  )
})

test('a solution set with a value missing between commas is refused with a hint', async () => {
  await assert.rejects(
    async () => await calculate('x in {2,}', {}),
    (e: Error & { hint?: string }) => /value is missing/.test(e.message) && !!e.hint,
  )
})

test('a solution set value that is a statement is refused with a hint', async () => {
  await assert.rejects(
    async () => await calculate('x in {y = 2}', {}),
    (e: Error & { hint?: string }) => /"="/.test(e.message) && !!e.hint,
  )
})

test('a syntax error in a solution set points into the typed input', async () => {
  let error: (Error & { pos?: number }) | undefined
  try {
    await calculate('x in {2, (3}', {})
  } catch (e) {
    error = e as Error & { pos?: number }
  }
  assert.equal(error?.pos, 11)
})

test('a solution set typesets with its values', () => {
  assert.equal(typesetInput('x in {2, -2}', {}), 'x \\in \\{ 2,\\ -2 \\}')
})

test('a solution set in degree mode reads back the same, with its radian calls written _rad', async () => {
  for (const input of ['cos(x)=1/3', 'x^2=sin(20)', 'x in {sin(31), 2}']) {
    const { symbolic } = await calculate(input, {}, false, 'deg')
    assert.match(symbolic, /_rad\(/, input)
    assert.equal((await calculate(symbolic, {}, false, 'deg')).symbolic, symbolic, input)
  }
})

test('a definition in degree mode typed back keeps its value, with its radian calls written _rad', async () => {
  for (const input of ['x = acos(1/3)', 'x = sin(20)']) {
    const { symbolic, numeric } = await calculate(input, {}, false, 'deg')
    assert.match(symbolic, /_rad\(/, input)
    assert.equal((await calculate(symbolic, {}, false, 'deg')).numeric, numeric, input)
  }
})

test('a bare radian expression in degree mode is written _rad and typed back as its value', async () => {
  const { numeric, symbolic } = await calculate('acos(1/3)', {}, false, 'deg')
  assert.match(symbolic, /_rad\(/)
  assert.equal((await calculate(symbolic, {}, false, 'deg')).numeric, numeric)
})

test('a bare expression with an unknown in degree mode typed back keeps its value', async () => {
  const cases: { input: string; vars: Record<string, string>; radians: string }[] = [
    { input: 'sin(y)', vars: { y: '0.5' }, radians: 'sin(1/180 * pi * y)' },
    {
      input: 'integrate(cos(x),x)',
      vars: { x: '0.5' },
      radians: '180sin(1/180 * pi * x)/pi',
    },
  ]
  for (const { input, vars, radians } of cases) {
    const { symbolic } = await calculate(input, {}, false, 'deg')
    assert.match(symbolic, /_rad\(/, input)
    assert.equal(
      (await calculate(symbolic, vars, false, 'deg')).numeric,
      (await calculate(radians, vars, false, 'rad')).numeric,
      input,
    )
  }
})

test('a name ending in Error does not stop the radian calls of an expression being written _rad', async () => {
  const { symbolic, symbolicTex } = await calculate('myError(y)+acos(1/3)', {}, false, 'deg')
  assert.match(symbolic, /arccos_rad\(1\/3\)/)
  assert.equal(radMarksIn(symbolicTex), radCallsIn(symbolic))
})

test('a bare radian expression in radian mode is not written _rad', async () => {
  for (const input of ['acos(1/3)', 'sin(y)', 'integrate(cos(x),x)']) {
    assert.doesNotMatch((await calculate(input, {})).symbolic, /_rad/, input)
  }
})

test('a solved single root in degree mode is written _rad and typed back as its value', async () => {
  const { kind, symbolic } = await calculate('2x = acos(1/3)', {}, false, 'deg')
  assert.equal(kind, 'eq')
  assert.match(symbolic, /_rad\(/)
  const value = symbolic.replace(/^x = /, '')
  assert.equal((await calculate(symbolic, {}, false, 'deg')).symbolic, value)
})

test('a radian call in a degree result is typeset with its rad subscript', async () => {
  for (const input of [
    '2x = acos(1/3)',
    'x = acos(1/3)',
    'x = sin(20)',
    'cos(x)=1/3',
    'x^2=sin(20)',
  ]) {
    const { symbolicTex } = await calculate(input, {}, false, 'deg')
    assert.match(symbolicTex, /\\mathrm\{rad\}/, input)
    assert.ok(parsesTex(symbolicTex), input)
  }
})

test('a solved root in degree mode shows its radian cos with the rad subscript, not the degree one', async () => {
  assert.equal(
    (await calculate('2x = acos(1/3)', {}, false, 'deg')).symbolicTex,
    'x = \\frac{90\\cos^{-1}_{\\mathrm{rad}}\\left(\\frac{1}{3}\\right)}{\\pi}',
  )
})

test('a radian result in radian mode, and a result with no radian call, keep their tex', async () => {
  assert.doesNotMatch((await calculate('2x = acos(1/3)', {})).symbolicTex, /mathrm\{rad\}/)
  assert.equal(
    (await calculate('x = 2+3', {}, false, 'deg')).symbolicTex,
    (await calculate('x = 2+3', {})).symbolicTex,
  )
})

// the rad marks in a tex, and the _rad calls in its text
const radMarksIn = (tex: string) => (tex.match(/_\{\\mathrm\{rad\}\}/g) ?? []).length
const radCallsIn = (text: string) => (text.match(/_rad\s*\(/g) ?? []).length

test('every radian call in a degree result has one rad mark in its tex', async () => {
  const inputs = [
    '2x = acos(1/3)',
    'x = acot(y) + acos(1/3)',
    'x = f(acos(1/3))',
    'x = acot(2) + acos(y)',
    'x^2 = sin(20)',
    'cos(x)=1/3',
    'solve(cos(x)=1/3, x)',
    'g(km)=sin(km)',
    'x = 3^50*sin(20)',
    'x = abs(sin(y),2)',
    'x = atan2(y, 2) + sin(4)',
    'x = csc(3) cot(4)',
    'x = sqrt(tan(2))',
    'x = sin(20)^2 + cos(y)',
    'x = asin(y)+sec(3)*y',
    'acos(1/3)',
    'sin(y)',
    'integrate(cos(x),x)',
  ]
  for (const input of inputs) {
    const { symbolic, symbolicTex } = await calculate(input, {}, false, 'deg')
    assert.equal(radMarksIn(symbolicTex), radCallsIn(symbolic), input)
    assert.ok(parsesTex(symbolicTex), input)
  }
})

test('a bare radian expression in degree mode has a rad mark for each _rad call', async () => {
  for (const input of ['acos(1/3)', 'sin(y)', 'integrate(cos(x),x)']) {
    const { symbolic, symbolicTex } = await calculate(input, {}, false, 'deg')
    assert.equal(radCallsIn(symbolic), 1, input)
    assert.equal(radMarksIn(symbolicTex), 1, input)
  }
})

test('a rad mark in a degree solution set goes after the head and its power', async () => {
  assert.equal(
    (await calculate('cos(x)=1/3', {}, false, 'deg')).symbolicTex,
    'x \\in \\{ \\frac{180\\cos^{-1}_{\\mathrm{rad}}\\left(\\frac{1}{3}\\right)}{\\pi},\\ \\frac{1}{\\pi}(-180\\arccos_{\\mathrm{rad}}(\\frac{1}{3})) \\}',
  )
})

test('a large value in a degree result keeps every digit in its tex', async () => {
  const { symbolicTex } = await calculate('x = 3^50*sin(20)', {}, false, 'deg')
  assert.match(symbolicTex.replace(/\\,/g, ''), /717897987691852588770249/)
})

test('a degree function keeps its parameter in italics, with the rad mark on its sine', async () => {
  assert.match(
    (await calculate('g(km)=sin(km)', {}, false, 'deg')).symbolicTex,
    /\\sin_\{\\mathrm\{rad\}\}\\left\(.*\\mathit\{km\}/,
  )
})

test('a variable named sin does not stop sin(2) reading in radians', async () => {
  const { symbolic, symbolicTex } = await calculate(
    'x = acos(1/3) + sin(2)',
    { sin: '1' },
    false,
    'deg',
  )
  assert.match(symbolic, /cos_rad\(1\/3\)/)
  assert.match(symbolic, /sin_rad\(1\/90 \* pi\)/)
  assert.equal(radMarksIn(symbolicTex), 2)
})

test('a built-in radian call is marked when the user owns a function named with its _rad', async () => {
  const vars = { sin_rad: 'sin_rad(x) = x+1' }
  const { symbolic, symbolicTex } = await calculate('x^2=sin(20)', vars, false, 'deg')
  assert.equal(radCallsIn(symbolic), 2)
  assert.equal(radMarksIn(symbolicTex), 2)
})

test('a root stored in degree mode keeps degree math, so using it gives the same value', async () => {
  const { define } = await calculate('x = acos(1/3)', {}, true, 'deg')
  assert.ok(define)
  assert.doesNotMatch(define.expr, /_rad/)
  const direct = (await calculate('acos(1/3)', {}, false, 'deg')).numeric
  assert.equal((await calculate('x', { x: define.expr }, false, 'deg')).numeric, direct)
})

test('a solution set whose values have braces is refused with a hint', async () => {
  for (const input of ['x in {arcsin(a) {|a| <= 1}, 2}', 'x in {{1},2}']) {
    await assert.rejects(
      async () => await calculate(input, {}),
      (e: Error & { hint?: string }) => /braces/.test(e.message) && !!e.hint,
      input,
    )
  }
})

test('a solution set typed with a comment reads as the set', async () => {
  assert.equal((await calculate('x in {2, -2} # both', {})).symbolic, 'x in {2, -2}')
})

test('approximate roots of a polynomial that equals zero are still solutions', async () => {
  assert.match((await calculate('x^5 - x - 1 = 0', {})).symbolic, /^x in \{/)
})

test('a root that math.js evaluates to another value is not stored', async () => {
  await assert.rejects(
    async () => await calculate('x+0 = (-8)^(1/3)', {}, true),
    /Can't solve for x/,
  )
})

test('lists are evaluated by math.js, not elementwise', async () => {
  assert.equal((await calculate('[1,2]*[3,4]', {})).numeric, '11')
  assert.equal((await calculate('[1,2]*[3,4]', {})).symbolic, '11')
  assert.equal((await calculate('1/[1,2;3,4]', {})).numeric, '[[-2, 1], [1.5, -0.5]]')
})

test('a list held in a variable is evaluated by math.js too', async () => {
  assert.equal((await calculate('x*y', { x: '[1,2]', y: '[3,4]' })).symbolic, '11')
})

test('free variables inside a list have no numeric value and do not throw', async () => {
  const r = await calculate('[1,x]*2', {})
  assert.equal(r.numeric, '')
  assert.equal(r.symbolic, '[1, x] * 2')
})

test('a non-integer power of a negative number takes the math.js principal value', async () => {
  assert.equal((await calculate('(-8)^(1/3)', {})).numeric, '1 + 1.7320508075689i')
  assert.equal((await calculate('(-8)^(1/3)', {})).symbolic, '1 + 1.7320508075689i')
})

test('a complex-valued power anywhere in the expression takes the math.js path', async () => {
  assert.equal((await calculate('2 + (-8)^(1/3)', {})).symbolic, '3 + 1.7320508075689i')
  assert.equal((await calculate('y + 2', { y: '(-8)^(1/3)' })).symbolic, '3 + 1.7320508075689i')
})

test('ordinary powers and roots keep their symbolic form', async () => {
  assert.equal((await calculate('8^(1/3)', {})).symbolic, '2')
  assert.equal((await calculate('sqrt(-4)', {})).symbolic, '2i')
  assert.equal((await calculate('x^(1/2)', {})).symbolic, 'sqrt(x)')
  assert.equal((await calculate('(-8)^2', {})).symbolic, '64')
})

const countRoots = (symbolic: string) => (symbolic.match(/,/g) ?? []).length + 1

test('complex roots that math.js would read as conjugates still solve', async () => {
  assert.match((await calculate('x*2 = sqrt(3)*i', {})).symbolic, /^x = /)
  assert.match((await calculate('x^2 = i', {})).symbolic, /^x in \{/)
  assert.match((await calculate('x/i = sqrt(2)/2', {})).symbolic, /^x = /)
})

test('a complex root is stored when its text reads back as its value', async () => {
  assert.deepEqual((await calculate('x*2 = sqrt(3)*i', {}, true)).define, {
    name: 'x',
    expr: '((sqrt(3)) / 2) * i',
  })
})

test('every root of an equation with large or cancelling terms is kept', async () => {
  assert.equal(countRoots((await calculate('x^2-1e4*x+1 = 0', {})).symbolic), 2)
  assert.equal(countRoots((await calculate('x^2-1e8*x+1 = 0', {})).symbolic), 2)
  assert.equal(countRoots((await calculate('4.9*x^2+20000*x-1e7 = 0', {})).symbolic), 2)
  assert.equal(countRoots((await calculate('x^3+x = 1e8', {})).symbolic), 3)
  assert.equal(countRoots((await calculate('x^5 - x - 1 = 0', {})).symbolic), 5)
})

test('a root that math.js evaluates to a different value is rejected at any scale', async () => {
  await assert.rejects(
    async () => await calculate('x*1e-10 = (-8)^(1/3)*1e-10', {}),
    /Can't solve for x/,
  )
  await assert.rejects(
    async () => await calculate('x^(1/3) = -1e-10', {}, true),
    /Can't solve for x/,
  )
})

test('a root too large for a double is shown but not stored', async () => {
  const r = await calculate('log(x) = 1000', {}, true)
  assert.ok(r.symbolic.startsWith('x = '), r.symbolic)
  assert.equal(r.define, undefined)
})

test('a square root of a negative number inside a larger expression keeps Compute Engine form', async () => {
  assert.equal((await calculate('(-4)^(1/2)*x', {})).symbolic, '2i * x')
})

test('functions math.js does not know keep the symbolic form', async () => {
  assert.equal((await calculate('ln(2)^2', {})).symbolic, 'log(2)^2')
  assert.equal((await calculate('y = ln(3)^2', {})).define?.name, 'y')
  assert.equal((await calculate('foo(2)^2+x', {})).symbolic, 'x + foo(2)^2')
})

test('an unknown function inside a list keeps the symbolic form and does not throw', async () => {
  assert.equal((await calculate('foo([1,2])', {})).symbolic, 'foo([1, 2])')
  assert.equal(
    (await calculate('[1,ln(2)]', {})).symbolic,
    (await calculate('[1,log(2)]', {})).symbolic,
  )
})

test('a result math.js cannot write as an expression shows the input instead', async () => {
  assert.equal((await calculate('size([1,2;3,4])', {})).symbolic, 'size([[1, 2], [3, 4]])')
})

test('a record result is written as its own text, not the input', async () => {
  const r = await calculate('lup([1,2;3,4])', {})
  assert.equal(r.symbolic, r.numeric)
})

test('a scaled quadratic keeps both roots and stores neither', async () => {
  const r = await calculate('3*(x^2-1e6*x+1) = 0', {}, true)
  assert.equal(countRoots(r.symbolic), 2)
  assert.equal(r.define, undefined)
})

test('a quadratic with a large constant keeps both roots and stores neither', async () => {
  const r = await calculate('x*(x-1e5) = 1', {}, true)
  assert.equal(countRoots(r.symbolic), 2)
  assert.equal(r.define, undefined)
})

test('a cubic with a large constant keeps all three roots and stores none', async () => {
  const r = await calculate('(x^3+x-1e8)/2 = 0', {}, true)
  assert.equal(countRoots(r.symbolic), 3)
  assert.equal(r.define, undefined)
})

test('a tangent equal to a large value still has a root', async () => {
  const r = await calculate('tan(x) = 1e10', {}, true)
  assert.ok(r.symbolic.startsWith('x = '), r.symbolic)
  assert.equal(r.define, undefined)
})

test('a root where a sub-expression is undefined is dropped', async () => {
  await assert.rejects(
    async () => await calculate('x+1/(x-2) = 2+1/(x-2)', {}),
    /Can't solve for x/,
  )
  await assert.rejects(async () => await calculate('x+log(x) = log(x)', {}), /Can't solve for x/)
})

test('a branch-sensitive power that math.js evaluates to another value rejects its root', async () => {
  await assert.rejects(async () => await calculate('1e9+x^(1/3) = 1e9-2', {}), /Can't solve for x/)
  await assert.rejects(
    async () => await calculate('x*1e-13 = (-8)^(1/3)*1e-13', {}),
    /Can't solve for x/,
  )
})

test('a result math.js cannot print as an expression keeps its numeric text', async () => {
  const r = await calculate('size([1,2;3,4])', {})
  assert.equal(r.numeric, '2,2')
  assert.equal(r.symbolic, 'size([[1, 2], [3, 4]])')
})

test('an object result never shows as [object Object] in the symbolic form', async () => {
  const r = await calculate('eigs([1,2;3,4])', {})
  assert.ok(!r.symbolic.includes('[object'), r.symbolic)
  assert.ok(r.symbolic.startsWith('{values: ['), r.symbolic)
})

test('eigs shows its eigenvalues and eigenvectors as text that reads back', async () => {
  const r = await calculate('eigs([2,1;1,2])', {})
  assert.ok(r.numeric.startsWith('{values: [1, 3], eigenvectors: ['), r.numeric)
  assert.ok(!r.numeric.includes('[object'), r.numeric)
  assert.equal(formatValue(evaluate(r.numeric)), r.numeric)
})

test('every math.js function that returns a record shows text that reads back', async () => {
  const calls = [
    'eigs([2,1;1,2])',
    'lup([2,1;1,2])',
    'qr([2,1;1,2])',
    'schur([2,1;1,2])',
    'slu(sparse([4,2;2,3]), 1, 0.001)',
  ]
  for (const input of calls) {
    const r = await calculate(input, {})
    assert.ok(r.numeric !== '' && !r.numeric.includes('[object'), `${input}: ${r.numeric}`)
    assert.equal(formatValue(evaluate(r.numeric)), r.numeric, input)
    if (r.ans) assert.doesNotThrow(() => evaluate(r.ans ?? ''), input)
  }
})

test('eigs typesets its record as labelled matrices, with no separate numeric chip', async () => {
  const r = await calculate('eigs([2,1;1,2])', {})
  assert.equal(r.symbolic, r.numeric)
  assert.notEqual(r.symbolicTex, r.inputTex)
  assert.ok(r.symbolicTex.includes('\\begin{bmatrix}'), r.symbolicTex)
  assert.ok(r.symbolicTex.includes('\\mathbf{values:}'), r.symbolicTex)
})

test('a root behind a large constant is stored when it is the only root', async () => {
  assert.equal((await calculate('x-299792458 = 0.1', {}, true)).define?.name, 'x')
  assert.equal((await calculate('x/3-1e8 = 0.1', {}, true)).define?.name, 'x')
  assert.equal((await calculate('x-1e8 = sqrt(2)', {}, true)).define?.name, 'x')
  assert.equal((await calculate('1/(x-1) = 1e9', {}, true)).define?.name, 'x')
})

test('a root that underflows to zero is shown, not refuted or stored', async () => {
  for (const input of ['log(x) = -800', 'x*e^800 = 1']) {
    const r = await calculate(input, {}, true)
    assert.ok(r.symbolic.startsWith('x = '), `${input}: ${r.symbolic}`)
    assert.equal(r.define, undefined, input)
  }
})

test('ans is the value of the previous result', async () => {
  assert.equal((await calculate('ans*2', withAns({}, '5'))).symbolic, '10')
})

test('ans with no previous result says so and hints at a calculation', async () => {
  await assert.rejects(
    async () => await calculate('ans*2', {}),
    (e: Error & { hint?: string }) =>
      /No previous result/.test(e.message) && /2\+3/.test(e.hint ?? ''),
  )
})

test('only expressions and value definitions give an ans', async () => {
  assert.equal((await calculate('2+3', {})).ans, '5')
  assert.equal((await calculate('y = 2+4', {})).ans, '6')
  assert.equal((await calculate('f(x) = x^2', {})).ans, undefined)
  assert.equal((await calculate('2+4 = 6', {})).ans, undefined)
  assert.equal((await calculate('x+2 = 4', {})).ans, undefined)
})

test('ans is math.js text, so it reads back to the value it stands for', async () => {
  const ans = (await calculate('sqrt(3)/2*i', {})).ans ?? ''
  assert.equal(String(evaluate(ans)), '0.8660254037844386i') // not the conjugate CE prints
  assert.equal(evaluate((await calculate('0.1+0.2', {})).ans ?? ''), 0.1 + 0.2)
})

test('ans keeps units and lists', async () => {
  const quantity = (await calculate('5 cm + 2 cm', {})).ans ?? ''
  assert.equal((await calculate('ans*2', withAns({}, quantity))).numeric, '14 cm')
  const list = (await calculate('[1,2]*2', {})).ans ?? ''
  assert.equal((await calculate('ans+1', withAns({}, list))).numeric, '[3, 5]')
})

test('ans inside a definition is expanded when the definition is made', async () => {
  const { define } = await calculate('y = ans*2', withAns({}, '5'))
  assert.equal((await calculate('y', { y: define!.expr })).symbolic, '10')
  assert.equal((await calculate('y + ans', withAns({ y: define!.expr }, '100'))).symbolic, '110')
})

test('ans is a reserved name and cannot be defined or called as a function', async () => {
  await assert.rejects(async () => await calculate('ans = 5', {}), /"ans" is reserved/)
  await assert.rejects(async () => await calculate('ans(x) = x', {}), /"ans" is reserved/)
  await assert.rejects(async () => await calculate('f(ans) = ans', {}), /"ans" is reserved/)
})

test('repeated ans*ans keeps the stored text short for plain numbers', async () => {
  let ans = '2'
  for (let i = 0; i < 6; i++) ans = (await calculate('ans*ans', withAns({}, ans))).ans ?? ''
  assert.ok(ans.length < 40, ans)
})

test('restore blanks a stored numeric that math.js printed as an object', async () => {
  const entry = { input: '2+4', ...(await calculate('2+4', {})) }
  const stored = { ...entry, numeric: '{a: [object Object]}' }
  assert.deepEqual(restore({ history: [stored] }).history, [{ ...entry, numeric: '' }])
})

test('restore drops an ans that is not math.js text', () => {
  const entry = { input: '2+3', inputTex: '', numeric: '', symbolic: '', symbolicTex: '' }
  assert.deepEqual(restore({ history: [{ ...entry, ans: 5 }] }).history, [])
  assert.deepEqual(restore({ history: [{ ...entry, ans: '2+' }] }).history, [])
  assert.deepEqual(restore({ history: [{ ...entry, ans: '5' }] }).history, [{ ...entry, ans: '5' }])
})

test('ans keeps digit runs exact: 2^64 then ans+1 is exact', async () => {
  const ans = (await calculate('2^64', {})).ans ?? ''
  assert.equal((await calculate('ans+1', withAns({}, ans))).symbolic, '18446744073709551617')
})

test('ans keeps a large sum exact: 10^20+1 then ans-10^20 gives 1', async () => {
  const ans = (await calculate('10^20+1', {})).ans ?? ''
  assert.equal((await calculate('ans-10^20', withAns({}, ans))).symbolic, '1')
})

test('ans of a random draw is the value that was shown', async () => {
  const drawn = await calculate('random()', {})
  assert.equal((await calculate('ans', withAns({}, drawn.ans))).numeric, drawn.numeric)
})

test('repeated ans+ans on a quantity stays short and keeps its value', async () => {
  let ans = (await calculate('1/3 @m', {})).ans ?? ''
  let last = await calculate('1/3 @m', {})
  for (let i = 0; i < 10; i++) {
    last = await calculate('ans+ans', withAns({}, ans))
    ans = last.ans ?? ''
  }
  assert.ok(ans.length < 200, ans)
  assert.ok(last.numeric.startsWith('341.333'), last.numeric)
})

test('a free-variable result too long for ans stores a marker, and using it is an error', async () => {
  let ans = (await calculate('x+1', {})).ans ?? ''
  let failure: Error | undefined
  for (let i = 0; i < 10 && failure === undefined; i++) {
    try {
      ans = (await calculate('ans*ans', withAns({}, ans))).ans ?? ''
    } catch (e) {
      failure = e as Error
    }
  }
  assert.equal(ans, '')
  assert.match(failure?.message ?? '', /can't be used as ans/)
})

test('a free-variable result is stored as text only when it is short, however it is combined', async () => {
  for (const src of ['x*sqrt(3)/2*i', 'log10(x)', 'x^(1/3)', 'abs(x)']) {
    let ans = (await calculate(src, {})).ans ?? ''
    for (let i = 0; i < 10 && ans !== ''; i++) {
      ans = (await calculate('ans+ans-ans', withAns({}, ans))).ans ?? ''
      assert.ok(ans.length <= 200, `${src}: ${ans.length} characters`)
    }
  }
})

const storedFunction = async (source: string, vars: Record<string, string> = {}) =>
  (await calculate(source, vars)).define!.expr

test('a function of t is defined although t is a unit', async () => {
  const r = await calculate('f(t)=2t+1', {})
  assert.equal(r.kind, 'def')
  assert.equal(r.define?.name, 'f')
})

test('functions of t with powers, sine and exponentials are defined', async () => {
  assert.equal((await calculate('f(t)=t^2+1', {})).define?.name, 'f')
  assert.equal((await calculate('f(t)=sin(t)', {})).define?.name, 'f')
  assert.equal((await calculate('f(t)=e^(-t)', {})).define?.name, 'f')
})

test('a function of b is defined although b is a unit', async () => {
  assert.equal((await calculate('f(b)=2b+1', {})).define?.name, 'f')
})

test('a definition shows its symbolic form and no numeric value', async () => {
  const r = await calculate('f(t)=2t+1', {})
  assert.equal(r.numeric, '')
  assert.equal(r.symbolic, '2t + 1')
  assert.ok(r.symbolicTex.includes('t'), r.symbolicTex)
})

test('a function of t gives its value when called', async () => {
  assert.equal((await calculate('f(2)', { f: await storedFunction('f(t)=2t+1') })).numeric, '5')
})

test('a function of t called with a unit argument keeps the unit', async () => {
  const vars = { g: await storedFunction('g(m,s)=m/s') }
  assert.equal((await calculate('g(6 @m, 2 @s)', vars)).numeric, '3 @m / @s')
})

test('a function body keeps a real unit next to its parameter', async () => {
  const vars = { f: await storedFunction('f(t)=t*5 cm') }
  assert.equal(vars.f, 'f(t) = t * (5 cm)')
  assert.equal((await calculate('f(2)', vars)).numeric, '10 cm')
})

test('a unit that is not a parameter stays a unit in a function body', async () => {
  const vars = { f: await storedFunction('f(x)=2 @b') }
  assert.equal((await calculate('f(1)', vars)).numeric, '2 @b')
})

test('a call sets ans to its value', async () => {
  const r = await calculate('f(2)', { f: await storedFunction('f(t)=2t+1') })
  assert.equal(r.ans, '5')
})

test('a stored function of t still works after it is saved and restored', async () => {
  const saved = JSON.parse(
    JSON.stringify({ history: [], vars: { f: await storedFunction('f(t)=2t+1') } }),
  )
  const { vars } = restore(saved)
  assert.equal((await calculate('f(2)', vars)).numeric, '5')
})

test('an equation can solve for x through a function of t', async () => {
  assert.equal(
    (await calculate('f(x)+1 = 8', { f: await storedFunction('f(t)=2t+1') })).symbolic,
    'x = 3',
  )
})

test('a function of t can be redefined with another parameter', async () => {
  const vars = { f: await storedFunction('f(t)=2t+1') }
  const redefined = { f: await storedFunction('f(x)=7', vars) }
  assert.equal((await calculate('f(2)', redefined)).numeric, '7')
})

test('a unit outside a function keeps its unit behaviour', async () => {
  assert.equal((await calculate('2 @t', {})).numeric, '2 @t')
  assert.equal((await calculate('2t+1', {})).symbolic, '2t + 1')
})

test('a definition with a unit beside its parameter shows no numeric value', async () => {
  assert.equal((await calculate('f(t)=t*5 cm', {})).numeric, '')
  assert.equal((await calculate('f(t)=2t', {})).numeric, '')
})

test('a parameterised body that needs math.js shows its input, not a CE-only form', async () => {
  const sources: [string, string][] = [
    ['f(x)=[1,2,3][x]', 'x'],
    ['f(x)=[x,1].^2', 'x'],
    ['f(x)=x.*2 cm', 'x'],
    ['f(x)=x>1 cm', 'x'],
    ['f(x)=5 cm*Pi*x', 'x'],
    ['f(t)=t*5 cm', 't'],
    ['f(x)=60 km/x', 'x'],
    ['f(x)=(-8)^(1/3)*x', 'x'],
    ['f(x)=x*[1,2]*[3,4]', 'x'],
    ['f(x)=x in cm', 'x'],
  ]
  for (const [source, param] of sources) {
    const r = await calculate(source, {})
    assert.equal(r.define?.name, 'f', source)
    assert.equal(r.numeric, '', source)
    assert.ok(!/\\qty|UnitConvert|Error/.test(r.symbolicTex), `${source}: ${r.symbolicTex}`)
    assert.ok(!/UnitConvert|Error/.test(r.symbolic), `${source}: ${r.symbolic}`)
    assert.ok(r.symbolic.includes(param), `${source}: ${r.symbolic}`)
  }
})

test('a parameter named like a constant is a symbol, not the constant', async () => {
  assert.equal((await calculate('f(i)=2i+1', {})).symbolic, '2 i + 1')
  assert.equal((await calculate('f(e)=e^2', {})).symbolic, 'e ^ 2')
})

test('a product that reads a name as a function does not stop the name solving later', async () => {
  await calculate('zed(3+2)', {})
  assert.match((await calculate('zed^2=4', {})).symbolic, /2/)
})

test('a name typed as a function in a product still solves in a later equation', async () => {
  await calculate('zed(zed+1)', {})
  assert.match((await calculate('zed^2+zed=6', {})).symbolic, /2/)
})

test('typesetInput gives the input tex that calculate stores', async () => {
  for (const input of ['2+3', '1/4', 'a = 1', 'f(x) = x^2', 'x^2 = 4']) {
    assert.equal(typesetInput(input), (await calculate(input, {})).inputTex, input)
  }
})

test('typesetInput typesets an equation without solving it', () => {
  assert.equal(typesetInput('x+y = 2'), ' x+ y = 2')
})

test('typesetInput reports a syntax error at its 0-based position, as calculate does', () => {
  assert.throws(() => typesetInput('2+*3'), { pos: 2 })
  assert.throws(() => typesetInput('2+*3'), { message: 'Value expected' })
})

test('typesetInput rejects an input calculate rejects before evaluating it', () => {
  assert.throws(() => typesetInput('x^2 ='), /Nothing on one side/)
  assert.throws(() => typesetInput('sqrt('))
})

// spaces differ between the typesetters, so they are dropped before comparing
const compactTex = (tex: string) => tex.replace(/\s+/g, '')

test('a command result that uses e or i as constants is typeset KaTeX can read', async () => {
  for (const input of ['solve(y^2=-1,y)', 'integrate(exp(x), x)', 'diff(exp(2*x), x)']) {
    assert.ok(parsesTex((await calculate(input, {})).symbolicTex), input)
  }
})

test('a command result is typeset as Compute Engine writes it', async () => {
  assert.equal(
    compactTex((await calculate('integrate(x*exp(x), x)', {})).symbolicTex),
    'x\\exponentialE^{x}-\\exponentialE^{x}',
  )
})

test('a command result falls back to math.js typesetting when Compute Engine writes \\times', async () => {
  assert.equal(
    (await calculate('integrate(sqrt(x), x)', {})).symbolicTex,
    '\\frac{2}{3}\\cdot{ x}^{\\frac{3}{2}}',
  )
})

test('a command result falls back when Compute Engine writes a power of a root', async () => {
  const tex = (await calculate('integrate(1000*x^(3/2), x)', {})).symbolicTex
  assert.ok(!tex.includes('\\sqrt{x}^'), tex)
  assert.ok(parsesTex(tex), tex)
})

test('a command result falls back when a power of a root has a nested radicand', async () => {
  const tex = (await calculate('diff((x^10+1)^(5/2), x)', {})).symbolicTex
  assert.ok(!tex.includes('\\sqrt{x^{10}+1}^'), tex)
  assert.ok(parsesTex(tex), tex)
})

test('a command result falls back when Compute Engine would glue a multi-letter name', async () => {
  const tex = (await calculate('integrate(speed*time, time)', {})).symbolicTex
  assert.ok(!tex.includes('\\mathrm{speed}'), tex)
  assert.ok(parsesTex(tex), tex)
})

test('a command result falls back when Compute Engine would put a name under an accent', async () => {
  const tex = (await calculate('diff(foo_bar*x, x)', {})).symbolicTex
  assert.ok(!tex.includes('\\overline'), tex)
  assert.ok(parsesTex(tex), tex)
})

test('a command result falls back when a name has a digit', async () => {
  assert.ok(!(await calculate('diff(x1^2, x1)', {})).symbolicTex.includes('\\mathrm{x1}'))
})

test('a command result keeps Compute Engine typesetting for known function names', async () => {
  assert.equal(
    compactTex((await calculate('diff(sin(x)*x, x)', {})).symbolicTex),
    'x\\cos(x)+\\sin(x)',
  )
})

test('a command result that Compute Engine typesets has no digit group separator', async () => {
  assert.ok(!(await calculate('integrate(x^2*10000, x)', {})).symbolicTex.includes('\\,'))
})

test('typesetInput brackets a sum under an integral or limit', () => {
  assert.equal(
    compactTex(typesetInput('integrate(x+1, x)')),
    '\\int\\left(x+1\\right)\\,\\mathrm{d}x',
  )
  assert.equal(compactTex(typesetInput('limit(x-1, x, 0)')), '\\lim_{x\\to0}\\left(x-1\\right)')
})

test('typesetInput brackets a parenthesised sum once', () => {
  assert.equal(
    compactTex(typesetInput('integrate((x+1), x)')),
    compactTex(typesetInput('integrate(x+1, x)')),
  )
})

test('typesetInput does not bracket a product under an integral', () => {
  assert.ok(!typesetInput('integrate(2*x, x)').includes('\\left('))
})

test('typesetInput unwraps a parenthesised diff body', () => {
  assert.equal(compactTex(typesetInput('diff((x+1), x)')), compactTex(typesetInput('diff(x+1, x)')))
})

// the same corpus of inputs, each with the variables it is typed against
const TYPESET_CORPUS: [string, Record<string, string>][] = [
  ['x = 2/b', { b: '3' }],
  ['x = 2/b', {}],
  ['f(x) = (x+1)/(x-1)', {}],
  ['f(t) = 2t km', {}],
  ['2 km + 3 m', {}],
  ['(x+1)^2 = 4', {}],
  ['x^(2+1)', {}],
  ['(5)', {}],
  ['integrate(x^2, x, 0, 1)', {}],
  ['diff(s^2, s)', {}],
  ['limit(sin(x)/x, x, 0)', {}],
  ['solve(x^2 = 4)', {}],
  ['x y', {}],
  ['2x', {}],
]

test('calculate and typesetInput give the same input tex for every corpus input', async () => {
  for (const [input, vars] of TYPESET_CORPUS) {
    assert.equal(typesetInput(input, vars), (await calculate(input, vars)).inputTex, input)
  }
})

test('the input tex of a definition italicises a variable named like a unit', async () => {
  assert.equal(compactTex((await calculate('x = 2/b', { b: '3' })).inputTex), 'x=\\frac{2}{b}')
})

test('the input tex keeps a unit upright when it is written with @', async () => {
  assert.equal(compactTex((await calculate('x = 2/@b', {})).inputTex), 'x=\\frac{2}{\\mathrm{b}}')
})

test('the input tex of a bare letter is italic, even when it is a unit letter', async () => {
  assert.equal(compactTex((await calculate('x = 2/b', {})).inputTex), 'x=\\frac{2}{b}')
})

test('the input tex of a fraction shows no brackets around its parts', async () => {
  assert.equal(compactTex((await calculate('(x+1)/(x-1)', {})).inputTex), '\\frac{x+1}{x-1}')
})

test('the input tex of a typed bracket around a number stays', async () => {
  assert.equal(compactTex((await calculate('(5)', {})).inputTex), '\\left(5\\right)')
})

test('every input tex and symbolic tex in the corpus parses with KaTeX', async () => {
  for (const [input, vars] of TYPESET_CORPUS) {
    const r = await calculate(input, vars)
    assert.ok(parsesTex(r.inputTex), `${input}: ${r.inputTex}`)
    assert.ok(parsesTex(r.symbolicTex), `${input}: ${r.symbolicTex}`)
  }
})

test('a bare single letter is a variable: 2a+4b is symbolic, with no unit error', async () => {
  const r = await calculate('2a+4b', {})
  assert.equal(r.numeric, '')
  assert.equal(r.symbolic, '2a + 4b')
})

test('solve takes a single letter that is also a unit name as its unknown', async () => {
  assert.equal((await calculate('solve(2x+a=4b, a)', {})).symbolic, 'a = 4b - 2x')
  assert.equal((await calculate('solve(a*x = 2, x)', {})).symbolic, 'x = 2/a')
})

test('a plain equation with two bare unknowns is refused as several unknowns', async () => {
  await assert.rejects(
    async () => await calculate('a/b=4', {}),
    /Can't solve for several unknowns \(a, b\)/,
  )
})

test('a unit written with @ is a unit: 3 @m keeps @ in its numeric and symbolic text', async () => {
  const r = await calculate('3 @m', {})
  assert.equal(r.numeric, '3 @m')
  assert.equal(r.symbolic, '3 @m')
  assert.ok(r.symbolicTex.includes('\\mathrm{m}'), r.symbolicTex)
})

test('a number times an undefined single letter that is a unit is symbolic, with a hint', async () => {
  const r = await calculate('3m', {})
  assert.equal(r.symbolic, '3m')
  assert.equal(r.hint, 'Did you mean 3 @m?')
})

test('2x and a defined letter give no unit hint', async () => {
  assert.equal((await calculate('2x', {})).hint, undefined)
  assert.equal((await calculate('3m', { m: '2' })).numeric, '6')
  assert.equal((await calculate('3m', { m: '2' })).hint, undefined)
})

test('algebra with a unit letter gives no unit hint', async () => {
  assert.equal((await calculate('2a+4b', {})).hint, undefined)
})

test('a conversion from a number times a unit letter keeps the hint', async () => {
  assert.equal((await calculate('3 m to cm', {})).hint, 'Did you mean 3 @m to cm?')
})

test('an assignment with a unit letter hints like an expression does', async () => {
  assert.equal((await calculate('x = 3m', {})).hint, 'Did you mean 3 @m?')
})

test('an unknown with a unit in an equation is refused with a hint', async () => {
  await assert.rejects(
    async () => await calculate('x @m = 3', {}),
    (e: Error & { hint?: string }) =>
      /Units can't be used in an equation/.test(e.message) && /Remove @m/.test(e.hint ?? ''),
  )
})

test('a closed equation that mixes a unit with a number is refused with a hint', async () => {
  for (const input of ['5 km = 3', '@m = 3'])
    await assert.rejects(
      async () => await calculate(input, {}),
      (e: Error & { hint?: string }) =>
        /Can't compare/.test(e.message) && /same unit/.test(e.hint ?? ''),
      input,
    )
})

test('a defined variable named like a unit does not change @m', async () => {
  assert.equal((await calculate('3 @m', { m: '2' })).numeric, '3 @m')
})

test('a unit result is kept as ans with @, so ans still means the same unit', async () => {
  const first = await calculate('3 @m', {})
  assert.equal(first.ans, '3 @m')
  assert.equal((await calculate('ans*2', { ans: first.ans ?? '' })).numeric, '6 @m')
})

test('a unit defined as a variable keeps its @ and reads back', async () => {
  assert.deepEqual((await calculate('y = 3 @m', {})).define, { name: 'y', expr: '3 @m' })
  assert.equal((await calculate('y*2', { y: '3 @m' })).numeric, '6 @m')
})

test('a stored definition with a bare letter stays symbolic, not a unit', async () => {
  const r = await calculate('y*2', { y: '3 * m' })
  assert.equal(r.numeric, '')
  assert.equal(r.symbolic, '6m')
})

test('@ on a multi-letter unit is a syntax error that names the unit without @', async () => {
  await assert.rejects(
    async () => await calculate('3 @cm', {}),
    (e: Error & { hint?: string }) =>
      /single-letter/.test(e.message) && /Write cm without @/.test(e.hint ?? ''),
  )
})

test('@ on a name that is not a unit is a syntax error with a hint', async () => {
  await assert.rejects(
    async () => await calculate('3 @x', {}),
    (e: Error & { hint?: string }) => /@x is not a unit/.test(e.message) && /@m/.test(e.hint ?? ''),
  )
  await assert.rejects(async () => await calculate('@', {}), /is not a unit/)
})

test('a unit is refused in a calculus command, and the refusal names it with @', async () => {
  await assert.rejects(
    async () => await calculate('diff(3 @m, x)', {}),
    (e: Error & { hint?: string }) =>
      /Units can't be used in diff/.test(e.message) && /Remove @m/.test(e.hint ?? ''),
  )
})

test('diff with no variable differentiates in the single letter, so diff(3m) is 3', async () => {
  assert.equal((await calculate('diff(3m)', {})).symbolic, '3')
})

test('a unit is never the variable of solve, so solve(3 @m = 6) has no unknown', async () => {
  await assert.rejects(
    async () => await calculate('solve(3 @m = 6)', {}),
    /Units can't be used in solve/,
  )
})

const oldEntry = (input: string, ans: string | undefined) => ({
  input,
  inputTex: input,
  numeric: '',
  symbolic: input,
  symbolicTex: input,
  ans,
})

test('a state saved before @ has its bare unit letters marked, in variables and ans', () => {
  const { history, vars } = restore({
    history: [oldEntry('3 m', '3 m')],
    vars: { y: '3 * m', k: '2 * h' },
  })
  assert.equal(vars.y, '3 * @m')
  assert.equal(vars.k, '2 * @h')
  assert.equal(history[0].ans, '3 @m')
  assert.equal(history[0].input, '3 m', 'history text is kept as it was typed')
})

test('a saved variable whose bare letter is a unit keeps that unit when a variable has the name', () => {
  assert.equal(restore({ vars: { m: '2', y: '3 * m' } }).vars.y, '3 * @m')
})

test('a saved function parameter named like a unit stays a parameter', () => {
  assert.equal(restore({ vars: { f: 'f(m) = 2 * m' } }).vars.f, 'f(m) = 2 * m')
})

test('a saved state of the current version is read as it was saved', () => {
  const state = { version: 2, history: [oldEntry('3 m', '3 m')], vars: { y: '3 * m' } }
  assert.deepEqual(restore(state).vars, { y: '3 * m' })
  assert.equal(restore(state).history[0].ans, '3 m')
})

test('a migrated state, saved again, is not migrated a second time', () => {
  const once = restore({ vars: { y: '3 * m' } })
  const again = restore({ version: 2, vars: once.vars, history: once.history })
  assert.equal(again.vars.y, '3 * @m')
})

test('a list of units keeps @ on every unit it holds', async () => {
  assert.equal((await calculate('[1 @m, 2 @m]', {})).numeric, '[1 @m, 2 @m]')
})

test('a built-in physical constant keeps @ on its single-letter units', async () => {
  assert.equal((await calculate('speedOfLight', {})).numeric, '2.99792458e+8 @m / @s')
})

test('a bare letter named like a stored variable is still a unit in a plain variable', () => {
  assert.equal(restore({ history: [], vars: { y: '3 m', m: '5' } }).vars.y, '3 @m')
})

test('a bare letter in ans is a unit even when a variable has that name', async () => {
  const good = await calculate('2+4', {})
  const entry = { input: '2+4', ...good, ans: '10 W' }
  assert.equal(restore({ vars: { W: '2' }, history: [entry] }).history[0].ans, '10 @W')
})

test('a stored function keeps a letter that is a function name as a unit', () => {
  const { vars } = restore({ vars: { m: 'm(x) = x ^ 2', f: 'f(x) = 3 m * x' } })
  assert.equal(vars.f, 'f(x) = 3 @m * x')
})

test('a function body keeps a letter that is a stored variable', () => {
  const { vars } = restore({ vars: { m: '5', f: 'f(x) = 3 m * x' } })
  assert.equal(vars.f, 'f(x) = 3 m * x')
})

test('a saved result with a unit is marked, and one without a unit is kept', async () => {
  const good = await calculate('2+4', {})
  const unit = { input: '3m', ...good, numeric: '3 m', symbolic: '3 m', ans: '3 m' }
  const algebra = { ...unit, numeric: '', symbolic: '2 a + 4 b', ans: undefined }
  const [marked, kept] = restore({ history: [unit, algebra] }).history
  assert.equal(marked.numeric, '3 @m')
  assert.equal(marked.symbolic, '3 @m')
  assert.equal(kept.symbolic, '2 a + 4 b')
})

test('an @ inside a name is refused with a hint to put a space before it', async () => {
  for (const input of ['x@m', '2x@m', '3k@g'])
    await assert.rejects(
      async () => await calculate(input, {}),
      (e: Error & { hint?: string }) => /@/.test(e.message) && /space before @/.test(e.hint ?? ''),
      input,
    )
})

test('a conversion or a quotient of a unit letter hints at the marked input', async () => {
  assert.equal((await calculate('90 min to h', {})).hint, 'Did you mean 90 min to @h?')
  assert.equal((await calculate('3 cm to m', {})).hint, 'Did you mean 3 cm to @m?')
  assert.equal((await calculate('10 km/h', {})).hint, 'Did you mean 10 km / @h?')
  assert.equal((await calculate('3 km + 20 m', {})).hint, 'Did you mean 3 km + 20 @m?')
})

test('a definition with a number times a unit letter hints too', async () => {
  assert.equal((await calculate('y = 3 m', {})).hint, 'Did you mean 3 @m?')
})

test('a unit letter times a number, or a negative one, hints in either order', async () => {
  assert.equal((await calculate('m*3', {})).hint, 'Did you mean @m * 3?')
  assert.equal((await calculate('-3m', {})).hint, 'Did you mean -3 @m?')
})

// the unknown names of a result are typeset like the input: italic, and never glued to each other
test('unknown names in a product are italic and separated by a middle dot, not glued', async () => {
  const result = await calculate('4Bit*8Byte', {})
  assert.equal(result.symbolic, '32 * Bit * Byte')
  assert.equal(compactTex(result.symbolicTex), '32\\cdot\\mathit{Bit}\\cdot\\mathit{Byte}')
})

test('two unknown letters in a product are separated, not glued', async () => {
  assert.match((await calculate('x y', {})).symbolicTex, /^\s*x\\cdot\s*y$/)
})

test('a result text with unknown names reads back as the same result', async () => {
  const { symbolic } = await calculate('4Bit*8Byte', {})
  assert.equal((await calculate(symbolic, {})).symbolic, symbolic)
})

test('a unit in different case from an unknown name hints at the unit', async () => {
  assert.equal((await calculate('4Bit*8Byte', {})).hint, 'Did you mean 4 bit * 8 byte?')
  assert.equal((await calculate('Bit', {})).hint, 'Did you mean bit?')
})

test('two unit names run together hint at both units, separated', async () => {
  assert.equal((await calculate('32 BitByte', {})).hint, 'Did you mean 32 bit byte?')
  assert.equal((await calculate('bitbyte', {})).hint, 'Did you mean bit byte?')
})

test('an ordinary unknown name gives no unit hint', async () => {
  assert.equal((await calculate('speed', {})).hint, undefined)
  assert.equal((await calculate('2 speed', {})).hint, undefined)
})

test('a defined name that differs from a unit only in case gives no hint', async () => {
  assert.equal((await calculate('Bit', { Bit: '5' })).hint, undefined)
})

test('a defined name that expands to a unit gives no hint when the input marks nothing', async () => {
  assert.equal((await calculate('y', { y: '3 m' })).hint, undefined)
  assert.equal((await calculate('x', { x: '2m' })).hint, undefined)
})

// results: roots, infinity, functions, subscripts, name products, solutions and unit hints
const valueOf = (text: string, scope: Record<string, number> = {}) => evaluate(text, scope)

test('a root power is written as a power that math.js reads back', async () => {
  assert.equal((await calculate('2^(1/3)', {})).symbolic, '2^(1/3)')
  assert.equal((await calculate('x^(1/3)', {})).symbolic, 'x^(1/3)')
  assert.ok(Math.abs(valueOf((await calculate('2^(1/3)', {})).symbolic) - 2 ** (1 / 3)) < 1e-12)
})

test('a root in a solution is written as a power, not as root(n)(x)', async () => {
  const { symbolic, symbolicTex } = await calculate('solve(x^3 = 2, x)', {})
  assert.ok(!symbolic.includes('root('), symbolic)
  assert.ok(!symbolicTex.includes('mathrm{root}'), symbolicTex)
})

test('0/0 and 1/0 keep their Compute Engine typesetting', async () => {
  assert.equal((await calculate('0/0', {})).symbolicTex, '\\operatorname{NaN}')
  assert.equal((await calculate('1/0', {})).symbolicTex, '\\tilde\\infty')
})

test('arcsin and arctan keep their Compute Engine typesetting', async () => {
  assert.equal(compactTex((await calculate('arcsin(x)', {})).symbolicTex), '\\arcsin(x)')
  assert.equal(compactTex((await calculate('arctan(x)', {})).symbolicTex), '\\arctan(x)')
})

test('subscripted names keep their subscript in results and inputs', async () => {
  assert.equal(compactTex((await calculate('x_1', {})).symbolicTex), 'x_1')
  assert.equal(compactTex((await calculate('theta_1', {})).symbolicTex), '\\theta_1')
  assert.match(compactTex((await calculate('x_max', {})).symbolicTex), /^x_\{/)
  assert.match(compactTex((await calculate('x_1', {})).inputTex), /x_\{1\}/)
  assert.match(compactTex((await calculate('x_max', {})).inputTex), /x_\{/)
})

test('a number before two or more names never glues them into one word', async () => {
  assert.ok(!compactTex((await calculate('2 a b', {})).symbolicTex).includes('ab'))
  assert.ok(!compactTex((await calculate('2 x y z', {})).symbolicTex).includes('xy'))
  assert.ok(!compactTex((await calculate('x^2 y', {})).symbolicTex).includes('yx'))
  assert.ok(!compactTex((await calculate('a b (c+d)', {})).symbolicTex).includes('ab'))
  for (const input of ['2 a b', '2 x y z', 'x^2 y', 'a b (c+d)']) {
    assert.ok(parsesTex((await calculate(input, {})).symbolicTex), input)
  }
})

test('abs of a name is written as abs(foo), which reads back', async () => {
  const { symbolic } = await calculate('abs(foo)', {})
  assert.equal(symbolic, 'abs(foo)')
  assert.equal((await calculate(symbolic, {})).symbolic, symbolic)
})

test('a solution names its unknown names in italic, like a command result', async () => {
  assert.match((await calculate('solve(x = speed + 1, x)', {})).symbolicTex, /\\mathit\{speed\}/)
})

test('a command result names its unknown names in italic', async () => {
  assert.match((await calculate('diff(speed*x, x)', {})).symbolicTex, /\\mathit\{speed\}/)
})

test('an input names its unknown names in italic', async () => {
  assert.match((await calculate('2 speed', {})).inputTex, /\\mathit\{speed\}/)
})

test('a number before a name that is no unit is not hinted, as 2 KB or 2 Nm are not', async () => {
  for (const input of ['2 KB', '2 Nm', '2 drag', 'drag', 'lift', 'mint']) {
    assert.equal((await calculate(input, {})).hint, undefined, input)
  }
})

test('a name in another case is hinted only when exactly one unit matches it', async () => {
  assert.equal((await calculate('2 KB', {})).hint, undefined)
  assert.equal((await calculate('Bit', {})).hint, 'Did you mean bit?')
})

test('a long unit in another case is hinted quickly, without trying every case of its name', async () => {
  const started = performance.now()
  const { hint } = await calculate('2 Quettaelectronvolts', {})
  const elapsed = performance.now() - started
  assert.equal(hint, 'Did you mean 2 quettaelectronvolts?')
  assert.ok(elapsed < 500, `took ${Math.round(elapsed)} ms`)
})

test('units run together are split only into unit words of three letters or more', async () => {
  assert.equal((await calculate('32 BitByte', {})).hint, 'Did you mean 32 bit byte?')
  assert.equal((await calculate('dragbit', {})).hint, undefined)
})

const refusalOf = async (input: string) => {
  try {
    await calculate(input, {})
  } catch (e) {
    return e as Error & { hint?: string; pos?: number }
  }
  assert.fail(`${input} was not refused`)
}

test('text, true and false are refused with what to write instead', async () => {
  const text = await refusalOf('"abc"')
  assert.equal(text.message, 'Text and true or false are not values here')
  assert.equal(text.hint, 'Write a number, name or unit, e.g. 3 cm.')
  assert.equal((await refusalOf('true')).hint, 'Write a number, name or unit, e.g. 3 cm.')
})

test('an empty input is refused with an example to type', async () => {
  const empty = await refusalOf('')
  assert.equal(empty.message, 'Nothing to calculate')
  assert.equal(empty.hint, 'Type an expression, e.g. 2+3.')
})

test('a number and a unit that are added are refused, with the same unit to write', async () => {
  const sum = await refusalOf('3 cm + 2')
  assert.equal(sum.message, "A number and a unit can't be added, subtracted or compared")
  assert.equal(sum.hint, 'Give both the same unit, e.g. 3 cm + 2 cm.')
})

test('units that cannot be compared are refused, with the same unit to write', async () => {
  assert.equal(
    (await refusalOf('1 @m = sqrt(1 @m) * sqrt(pi)')).hint,
    'Write both sides in the same unit, e.g. 5 km = 5000 @m.',
  )
})

test('a conversion to a number is refused, with a unit to convert to', async () => {
  assert.equal((await refusalOf('5 @m to 2')).hint, 'Convert to a unit alone, e.g. 5 @m to km.')
})

test('a matrix whose sizes do not fit is refused with a size hint, never a syntax hint', async () => {
  const sizes = await refusalOf('[1,2;3,4] * [1,2,3]')
  assert.match(sizes.message, /^Dimension mismatch in multiplication/)
  assert.equal(
    sizes.hint,
    'Check the sizes: matrix rows need equal length, a product needs its sizes to fit, and a power needs a square matrix.',
  )
  assert.equal((await refusalOf('[1,2;3]')).pos, 7)
  assert.doesNotMatch((await refusalOf('[1,2;3]')).hint ?? '', /syntax/)
})

test('an error the calculator does not know is passed on unchanged', async () => {
  const vars = {}
  Object.defineProperty(vars, 'a', {
    enumerable: true,
    get() {
      throw new TypeError('a programming error')
    },
  })
  await assert.rejects(
    async () => await calculate('a+1', vars),
    (e: unknown) => e instanceof TypeError && e.message === 'a programming error' && !('hint' in e),
  )
})

test('a definite integral shades the interval it covers under its integrand', async () => {
  const entry = await calculate('integrate(x^2, x, 0, 1)', {})
  assert.deepEqual(entry.plot, ['x ^ 2'])
  assert.deepEqual(entry.area, { from: '0', to: '1' })
})

test('reversed bounds are kept as typed; the shade reads them as the same region', async () => {
  assert.deepEqual((await calculate('integrate(x^2, x, 1, 0)', {})).area, { from: '1', to: '0' })
})

test('an infinite bound is kept as text, since JSON cannot hold an infinity', async () => {
  assert.deepEqual((await calculate('integrate(exp(-x), x, 0, Infinity)', {})).area, {
    from: '0',
    to: 'Infinity',
  })
})

test('a bound that is a defined name is shaded at its value', async () => {
  assert.deepEqual((await calculate('integrate(x^2, x, 0, c)', { c: '2' })).area, {
    from: '0',
    to: '2',
  })
})

test('a bound with a free name has no number to shade to, and the curve still plots', async () => {
  const entry = await calculate('integrate(x^2, x, 0, b)', {})
  assert.deepEqual(entry.plot, ['x ^ 2'])
  assert.equal(entry.area, undefined)
})

test('an indefinite integral and a derivative have no area', async () => {
  assert.equal((await calculate('integrate(x^2, x)', {})).area, undefined)
  assert.equal((await calculate('diff(x^2)', {})).area, undefined)
})

test('a solve keeps its real roots as numbers for the graph', async () => {
  const roots = (await calculate('solve(x^2 = 4, x)', {})).roots ?? []
  assert.deepEqual(
    [...roots].sort((a, b) => a - b),
    [-2, 2],
  )
})

test('a root that is not real has no number on the graph and is left out', async () => {
  const entry = await calculate('solve(x^2 = -1, x)', {})
  assert.deepEqual(entry.plot, ['x ^ 2', '-1'])
  assert.equal(entry.roots, undefined)
})

test('restore keeps a valid shade and roots with their plot, and drops malformed ones', async () => {
  const plotted = await calculate('integrate(exp(-x), x, 0, Infinity)', {})
  const entry = { input: 'integrate(exp(-x), x, 0, Infinity)', ...plotted }
  assert.deepEqual(restore({ history: [entry] }).history, [entry])
  const solved = { input: 'solve(x^2 = 4, x)', ...(await calculate('solve(x^2 = 4, x)', {})) }
  assert.deepEqual(restore({ history: [{ ...solved, roots: [-2, 2] }] }).history[0].roots, [-2, 2])
  assert.equal(restore({ history: [{ ...solved, roots: [] }] }).history[0].roots, undefined)
  assert.equal(restore({ history: [{ ...solved, roots: ['2'] }] }).history[0].roots, undefined)
  const shaded = { ...entry, area: { from: '0', to: '1' } }
  assert.deepEqual(restore({ history: [shaded] }).history[0].area, { from: '0', to: '1' })
  assert.equal(
    restore({ history: [{ ...entry, area: { from: 'a', to: '1' } }] }).history[0].area,
    undefined,
  )
  assert.equal(restore({ history: [{ ...entry, area: { from: '0' } }] }).history[0].area, undefined)
  const withoutPlot = { ...entry, plot: 'exp(-x)' }
  assert.equal(restore({ history: [withoutPlot] }).history[0].area, undefined)
  assert.equal(restore({ history: [{ ...entry, plot: [] }] }).history[0].area, undefined)
})

test('a decimal result shows 14 significant digits, with no float noise', async () => {
  const sum = await calculate('0.1+0.2', {})
  assert.equal(sum.symbolic, '0.3')
  assert.equal(sum.numeric, '0.3')
  assert.equal((await calculate('1.1*3', {})).numeric, '3.3')
})

test('a math.js value shows 14 significant digits beside its exact result', async () => {
  assert.equal((await calculate('1/7 + 1', {})).numeric, '1.1428571428571')
  assert.equal((await calculate('1/7 + 1', {})).symbolic, '8/7')
})

test('a Compute Engine approximation shows 12 significant digits beside its exact result', async () => {
  assert.equal((await calculate('integrate(x^2, 0, 1)', {})).numeric, '0.333333333333')
  assert.equal((await calculate('integrate(x^2, 0, 1)', {})).symbolic, '1/3')
})

test('cubic roots show 14 significant digits each', async () => {
  assert.equal(
    (await calculate('x^3-3x+1 = 0', {})).symbolic,
    'x in {-1.8793852415718, 0.34729635533386, 1.532088886238}',
  )
})

test('a complex root rounds its real and imaginary parts apart', async () => {
  assert.equal(
    (await calculate('x^3+x = 1e8', {})).symbolic,
    'x in {464.15816521638, -232.07908260819 + 401.97400631481i, -232.07908260819 - 401.97400631481i}',
  )
})

test('a rounded root keeps every digit it is stored with', async () => {
  assert.equal((await calculate('x/3 = 2^0.5', {}, true)).define?.expr, '4.242640687119285')
})

test('an exact result keeps its full precision for ans and for later input', async () => {
  assert.equal((await calculate('0.1+0.2', {})).ans, '0.1 + 0.2')
  assert.equal((await calculate('2^0.5 * 3', {})).ans, '(2 ^ 0.5) * 3')
})

test('a power of two shows its exact integer, with its approximation in exponent form', async () => {
  const power = await calculate('2^100', {})
  assert.equal(power.symbolic, '1267650600228229401496703205376')
  assert.equal(power.numeric, '1.2676506002282e+30')
  assert.ok(power.symbolicTex.includes('1\\,267'), power.symbolicTex)
})

// the exact text and TeX of a result are Compute Engine's, so they match what master writes
const EXACT_MASTER: readonly [string, string, string][] = [
  ['2^70/3', '1180591620717411303424/3', '\\frac{1\\,180\\,591\\,620\\,717\\,411\\,303\\,424}{3}'],
  ['10^400', '1e+400', '1\\cdot10^{400}'],
  ['0.1^400', '1e-400', '1.0\\cdot10^{-400}'],
  ['25!', '15511210043330985984e+6', '15\\,511\\,210\\,043\\,330\\,985\\,984\\,000\\,000'],
  [
    '1e30/7',
    '1.42857142857142857143e+29',
    '1.428\\,571\\,428\\,571\\,428\\,571\\,428\\,571\\,4\\cdot10^{29}',
  ],
  ['100000000000000000+1', '100000000000000001', '100\\,000\\,000\\,000\\,000\\,001.0'],
  [
    '[1e14+0.3i, 2]',
    '[100000000000000 + 0.3i, 2]',
    '\\begin{bmatrix}1\\cdot10^{+14}+0.3 i\\\\2\\end{bmatrix}',
  ],
]

for (const [input, symbolic, tex] of EXACT_MASTER) {
  test(`the exact result of ${input} is written as the calculator pins it`, async () => {
    const shown = await calculate(input, {})
    assert.equal(shown.symbolic, symbolic)
    assert.equal(shown.symbolicTex, tex)
  })
}

test('a complex matrix keeps its imaginary part when its approximation is rounded', async () => {
  assert.ok((await calculate('[1e14+0.3i, 2]', {})).numeric.includes('0.3i'))
})

test('X% of Y and X% off Y calculate as percentages', async () => {
  assert.equal((await calculate('20% of 80', {})).numeric, '16')
  assert.equal((await calculate('20% of 80 + 5', {})).numeric, '21')
  assert.equal((await calculate('50% of (2+2)', {})).numeric, '2')
  assert.equal((await calculate('15% off 49.90', {})).numeric, '42.415')
})

test('a percent of keeps the unit of its operand', async () => {
  assert.equal((await calculate('20% of 80 @m', {})).numeric, '16 @m')
})

test('a percent of with no number after of is refused with a hint', async () => {
  await assert.rejects(async () => await calculate('20% of', {}), {
    message: /number after of/,
    hint: /20% of 80/,
  })
})

test('of stays a plain name when it is defined', async () => {
  assert.equal((await calculate('of * 3', { of: '2' })).numeric, '6')
})

test('a percent of is typeset as a fraction times its operand', () => {
  assert.equal(typesetInput('20% of 80'), '\\frac{20}{100}\\cdot80')
})

test('a percent of the product of a factor and the percent is read left to right', async () => {
  assert.equal((await calculate('2*20% of 80', {})).numeric, '32')
  assert.equal((await calculate('20% of -80', {})).numeric, '-16')
  assert.equal((await calculate('20% of (2+2)^2', {})).numeric, '3.2')
})

test('a percent off after a factor or another percent off takes the operand after it', async () => {
  assert.equal((await calculate('2*15% off 50', {})).numeric, '85')
  assert.equal((await calculate('30*20% off 50', {})).numeric, '1200')
  assert.equal((await calculate('10% off 20% off 100', {})).numeric, '72')
})

test('a percent word with nothing after it is refused, even at the end of a statement', async () => {
  await assert.rejects(async () => await calculate('20 % off', {}), {
    message: /number after off/,
    hint: /20% off 80/,
  })
  await assert.rejects(async () => await calculate('1+20% of', {}), { pos: 4 })
})

test('of stays a plain name in a modulo and in a definition', async () => {
  assert.equal((await calculate('20 mod of', { of: '7' })).numeric, '6')
  assert.equal((await calculate('7 % of', { of: '5' })).numeric, '2')
  assert.equal((await calculate('of = 5', {})).numeric, '5')
})

test('a defined of or off followed by a sign is a modulo in a sum', async () => {
  assert.equal((await calculate('7 % of - 1', { of: '5' })).numeric, '1')
  assert.equal((await calculate('7 % of + 1', { of: '5' })).numeric, '3')
  assert.equal((await calculate('20 % off - 3', { off: '6' })).numeric, '-1')
  assert.equal((await calculate('7 % of(3)', { of: 'of(x) = x + 1' })).numeric, '3')
})

test('a sign after a bracket starts a discount in a list', async () => {
  assert.equal((await calculate('[-20% off 100, 5]', {})).numeric, '[120, 5]')
})

test('a percent of a bracket takes the percent of each element', async () => {
  assert.equal((await calculate('20% of [1,2]', {})).numeric, '[0.2, 0.4]')
})

test('a percent in a stored definition is restored and typeset without being read again', async () => {
  const { define } = await calculate('b = 20 % (of)', { of: '5' })
  assert.ok(define)
  const vars = { of: '5', b: define.expr }
  assert.equal((await calculate('b', vars)).numeric, '0')
  assert.doesNotThrow(() => typesetInput('b = 20 % (of)', { of: '5' }))
})

test('a syntax error after a percent is reported at its place in the typed input', async () => {
  await assert.rejects(async () => await calculate('20% of 80 +*', {}), { pos: 11 })
})

test('a function parameter named of or off is a name in its definition', async () => {
  await assert.doesNotReject(async () => await calculate('f(of) = 7 % of', {}))
  await assert.doesNotReject(async () => await calculate('f(off) = 7 % off', {}))
  assert.doesNotThrow(() => typesetInput('f(of) = 7 % of', {}))
})

test('a percent of with a parameter named of still reads as a percent', async () => {
  await assert.doesNotReject(async () => await calculate('f(of) = 20% of of', {}))
})

test('a percent off with an exponent literal calculates on the whole number', async () => {
  assert.equal((await calculate('1e-2% off 80', {})).numeric, '79.992')
})

test('factor and expand are typeset as operator names with their argument', () => {
  assert.ok(typesetInput('factor(x^2-1)').startsWith('\\operatorname{factor}\\left('))
  assert.ok(typesetInput('expand((x+1)^2)').startsWith('\\operatorname{expand}\\left('))
})

test('factor with no variable gives the example to write', async () => {
  await assert.rejects(
    async () => await calculate('factor(60)', {}),
    (e: Error & { hint?: string }) => /e\.g\. factor\(x\^2-1\)/.test(e.hint ?? ''),
  )
})
// the calculator in degree mode, with `vars` as the input is typed against
const inDegrees = async (input: string, vars = {}) => await calculate(input, vars, false, 'deg')

test('radians stay the default: sin(30) is the sine of 30 radians', async () => {
  assert.equal((await calculate('sin(30)', {})).numeric, numberText(Math.sin(30), 14))
  assert.equal((await calculate('sin(30)', {}, false, 'rad')).numeric, numberText(Math.sin(30), 14))
})

test('in degree mode a trigonometric name takes its argument in degrees', async () => {
  assert.equal((await inDegrees('sin(30)')).numeric, '0.5')
  assert.equal((await inDegrees('sin(30)')).symbolic, '1/2')
  assert.equal((await inDegrees('cos(60)')).numeric, '0.5')
  assert.equal((await inDegrees('tan(45)')).numeric, '1')
})

test('in degree mode an inverse trigonometric name gives degrees', async () => {
  assert.equal((await inDegrees('asin(0.5)')).numeric, '30')
  assert.equal((await inDegrees('arccos(0.5)')).numeric, '60')
  assert.equal((await inDegrees('atan2(1, 1)')).numeric, '45')
})

test('in degree mode an angle unit is respected', async () => {
  assert.equal((await inDegrees('sin(30 deg)')).numeric, '0.5')
  assert.ok(Math.abs(Number((await inDegrees('sin(pi rad)')).numeric)) < 1e-12)
})

test('in degree mode a hyperbolic name is still radian', async () => {
  assert.equal((await inDegrees('sinh(1)')).numeric, numberText(Math.sinh(1), 14))
})

test('in degree mode a solve gives every degree angle in the range', async () => {
  assert.equal((await inDegrees('sin(x) = 1/2')).symbolic, 'x in {30, 150}')
  assert.equal((await calculate('sin(x) = 1/2', {})).kind, 'eq')
})

test('in degree mode a derivative is in degrees: its value at 0 is pi/180', async () => {
  const { symbolic } = await inDegrees('diff(sin(x), x)')
  assert.ok(
    Math.abs(Number((await calculate(symbolic, { x: '0' })).numeric) - Math.PI / 180) < 1e-12,
  )
})

test('a definition typed in degree mode keeps its degrees when the mode changes', async () => {
  const { define } = await inDegrees('f(x) = sin(x)')
  assert.equal(define?.expr, 'f(x) = sin_deg(x)')
  const vars = { f: define?.expr ?? '' }
  assert.equal((await calculate('f(30)', vars, false, 'rad')).numeric, '0.5')
})

test('a stored value typed in degree mode is still degrees after the mode changes', async () => {
  const { define } = await inDegrees('a = sin(30)')
  const vars = { a: define?.expr ?? '' }
  assert.equal((await calculate('a', vars, false, 'rad')).numeric, '0.5')
})

test('a result typed in degree mode is still degrees when ans is read in radians', async () => {
  const { ans } = await inDegrees('sin(30)')
  assert.equal((await calculate('ans*2', { ans: ans ?? '' }, false, 'rad')).numeric, '1')
})

test('a degree error points at the typed character, past the names the translation lengthened', async () => {
  // sin_deg(30) is longer than sin(30) by one letter, so the bracket after 30 is one character later in the translation
  await assert.rejects(async () => await inDegrees('sin(30) + )'), { pos: 10 })
})

test('typesetInput shows a degree function with its degree subscript', () => {
  assert.match(typesetInput('sin(30)', {}, 'deg'), /\\sin_\{\\mathrm\{deg\}\}/)
  assert.doesNotMatch(typesetInput('sin(30)', {}, 'rad'), /deg/)
})

// what the calculator shows for `input` in `angle`, or the message it fails with
const outcomeOf = async (input: string, angle: 'rad' | 'deg') => {
  try {
    const { numeric, symbolic } = await calculate(input, {}, false, angle)
    return { numeric, symbolic }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

test('a unit named like a trigonometric name still converts in degree mode', async () => {
  assert.deepEqual(await outcomeOf('90 sec to min', 'deg'), await outcomeOf('90 sec to min', 'rad'))
  assert.equal((await inDegrees('90 sec to min')).numeric, '1.5 min')
})

test('a wrong number of arguments is reported as in radian mode', async () => {
  for (const input of ['sin(1,2)', 'sin()', 'atan2(1)', 'sin(1,2) + 3 cm']) {
    assert.deepEqual(await outcomeOf(input, 'deg'), await outcomeOf(input, 'rad'), input)
  }
})

test('a message about a wrong number of arguments names the radian function', async () => {
  assert.equal(
    (await outcomeOf('sin(1,2) + 3 cm', 'deg')).error,
    (await outcomeOf('sin(1,2) + 3 cm', 'rad')).error,
  )
  assert.match((await outcomeOf('sin(1,2) + 3 cm', 'deg')).error ?? '', /function sin /)
})

test('an inverse degree function shows its degrees, not a multiple of pi', async () => {
  assert.equal((await inDegrees('asin(0.5)')).symbolic, '30')
  assert.equal((await inDegrees('asin(0.5)')).numeric, '30')
})

test('a product of 180/pi and an inverse in radians shows its degrees', async () => {
  assert.equal((await calculate('180/pi*asin(0.5)', {})).symbolic, '30')
})

test('an exact inverse in radians keeps its decimal form', async () => {
  assert.equal((await calculate('asin(0.5)', {})).symbolic, '0.523598775598298873077')
})

test('a user function named sind is an ordinary name in degree mode', async () => {
  const { define } = await calculate('sind(x) = 5', {}, false, 'deg')
  assert.equal(
    (await calculate('sind(30)', { sind: define?.expr ?? '' }, false, 'deg')).numeric,
    '5',
  )
})

test('a radian result inserted in degree mode keeps its value', async () => {
  for (const input of ['sin(37)', 'atan(3)/2', 'diff(sin(x))']) {
    const shown = await calculate(input, {}, false, 'deg')
    const inserted = radianCallsText(shown.symbolic, ownedNames('', {}))
    assert.equal((await calculate(inserted, {}, false, 'deg')).symbolic, shown.symbolic, input)
  }
})

test('a variable or function named with a trigonometric _rad or _deg suffix is reserved', async () => {
  const reserved = { message: /"sin_rad" is reserved/, hint: /Pick another name/ }
  for (const angle of ['rad', 'deg'] as const) {
    await assert.rejects(async () => await calculate('sin_rad = 3', {}, false, angle), reserved)
  }
  await assert.rejects(async () => await calculate('sin_deg = 3', {}), {
    message: /"sin_deg" is reserved/,
  })
  await assert.rejects(async () => await calculate('arcsin_rad = 2', {}), {
    message: /"arcsin_rad" is reserved/,
  })
})

test('a semicolon inside a comment does not start a statement that is checked', async () => {
  const input = 'x in {2, -2} # roots; sin_deg = 3'
  assert.equal((await calculate(input, {}, false, 'rad')).symbolic, 'x in {2, -2}')
})

test('a semicolon inside a string does not start a statement that is checked', async () => {
  const message = async (input: string) => {
    try {
      await calculate(input, {}, false, 'rad')
      return ''
    } catch (e) {
      return (e as Error).message
    }
  }
  assert.doesNotMatch(await message('"a;sin_deg = 3"'), /reserved/)
})

test('a reserved name before a comment still errors', async () => {
  await assert.rejects(async () => await calculate('sin_deg = 3 # note', {}, false, 'rad'), {
    message: /"sin_deg" is reserved/,
  })
})

test('a semicolon inside a comment does not make a name owned', () => {
  const owned = ownedNames('map([30], tan) # a; tan = 2', {})
  assert.equal(owned.names.has('tan'), false)
})

test('a degree result with acot reads back with its radian call written _rad', async () => {
  assert.equal((await calculate('acot(y)', {}, false, 'deg')).symbolic, '180acot_rad(y)/pi')
})

test('a result with acot, asec, acsc or atan2 reads back as its value, in both modes', async () => {
  for (const input of ['acot(y)', 'asec(y)', 'acsc(y)', 'atan2(y, 3)']) {
    for (const angle of ['rad', 'deg'] as const) {
      const { symbolic } = await calculate(input, {}, false, angle)
      assert.doesNotMatch(symbolic, /arc|Arc/, `${input} ${angle}`)
      assert.equal(
        (await calculate(symbolic, { y: '2' }, false, angle)).numeric,
        (await calculate(input, { y: '2' }, false, angle)).numeric,
        `${input} ${angle}`,
      )
    }
  }
})

test('a degree callback is written in tex as its name with the degree subscript, as a function', async () => {
  const { symbolicTex } = await calculate('map([y, 1], acot)', {}, false, 'deg')
  assert.match(symbolicTex, /\\mathrm\{acot\}_\{\\mathrm\{deg\}\}/)
  assert.doesNotMatch(symbolicTex, /acot\\_deg/)
})

test('a degree callback beside a radian call keeps one rad mark, on the call', async () => {
  const { symbolicTex } = await calculate('map([y, 1], acot) + sin_rad(y)', {}, false, 'deg')
  assert.equal(radMarksIn(symbolicTex), 1)
  assert.match(symbolicTex, /\\mathrm\{acot\}_\{\\mathrm\{deg\}\}/)
})

test('a solve with store on does not define a reserved trigonometric name', async () => {
  for (const angle of ['rad', 'deg'] as const)
    assert.equal(
      (await calculate('solve(2*sin_deg=6, sin_deg)', {}, true, angle)).define,
      undefined,
      angle,
    )
})

test('sin_rad(x)=0.5 is an equation read as sin(x)=0.5, not a reserved definition', async () => {
  assert.equal(
    (await calculate('sin_rad(x)=0.5', {}, false, 'rad')).symbolic,
    (await calculate('sin(x)=0.5', {}, false, 'rad')).symbolic,
  )
  assert.equal((await calculate('sin_rad(x)=0.5', {}, false, 'deg')).kind, 'eq')
  assert.equal((await calculate('sin_rad(x)=0.5', {}, true, 'deg')).define, undefined)
})

test('sin_rad(x)=x+1 is an equation that does not define anything, as sin(x)=x+1 is not', async () => {
  for (const angle of ['rad', 'deg'] as const)
    await assert.rejects(async () => await calculate('sin_rad(x)=x+1', {}, true, angle), {
      message: /Can't solve for x/,
    })
})

test('a variable named as a trigonometric function does not change a call in degree mode', async () => {
  assert.equal(
    (await calculate('sin(30)', { sin: '2' }, false, 'deg')).numeric,
    (await calculate('sin(30)', {}, false, 'deg')).numeric,
  )
  assert.equal(
    (await calculate('arcsin(0.5)', { arcsin: '3' }, false, 'deg')).numeric,
    (await calculate('arcsin(0.5)', {}, false, 'deg')).numeric,
  )
})

test('a user function named as a trigonometric function keeps its call in degree mode', async () => {
  assert.equal(
    (await calculate('arcsin(0.5)', { arcsin: 'arcsin(x) = 7*x' }, false, 'deg')).numeric,
    '3.5',
  )
})

test('a variable named as a trigonometric function still calls the built-in one in radian mode', async () => {
  assert.equal(
    (await calculate('sin(1)', { sin: '2' }, false, 'rad')).numeric,
    (await calculate('sin(1)', {})).numeric,
  )
})

test('a parameter named sin does not stop its radian call being written _rad', async () => {
  const { symbolic } = await calculate('f(a,sin)=max(a,sin)+sin_rad(a)', {}, false, 'deg')
  assert.match(symbolic, /sin_rad\(a\)/)
  assert.match(symbolic, /max\(a, sin\)/)
})

test('a radian callback result in degree mode is written _rad and reads back as radian', async () => {
  for (const input of ['map([y,60],sin_rad)', 'f(x)=map([x,1],cos_rad)']) {
    const shown = await inDegrees(input)
    assert.match(shown.symbolic, /_rad/, input)
    assert.equal((await inDegrees(shown.symbolic)).symbolic, shown.symbolic, input)
    assert.equal(
      (await calculate(shown.symbolic, {}, false, 'rad')).symbolic,
      (await calculate(input, {}, false, 'rad')).symbolic,
      input,
    )
  }
})

test('a radian callback result in degree mode shows its rad subscript in the tex', async () => {
  assert.equal(
    (await inDegrees('map([y,60],sin_rad)')).symbolicTex,
    String.raw`\mathrm{map}\left(\begin{bmatrix} y\\60\end{bmatrix}, \mathrm{sin}_{\mathrm{rad}}\right)`,
  )
  assert.equal(
    (await calculate('map([y,60],sin)', {}, false, 'rad')).symbolicTex,
    String.raw`\mathrm{map}\left(\begin{bmatrix} y\\60\end{bmatrix}, sin\right)`,
  )
})

test('a radian callback beside a radian call in degree mode marks both in the tex', async () => {
  assert.equal(
    (await inDegrees('map([y,60],sin_rad)+sin_rad(y)')).symbolicTex,
    String.raw`\mathrm{map}\left(\begin{bmatrix} y\\60\end{bmatrix}, \mathrm{sin}_{\mathrm{rad}}\right)+\sin_{\mathrm{rad}}\left( y\right)`,
  )
})

test('a definition whose parameter is named sin shows it unchanged in degree mode', async () => {
  assert.equal((await inDegrees('f(a,sin)=max(a,sin)')).symbolic, 'max(a, sin)')
})

test('a definition pasted in degree mode keeps a parameter named sin', () => {
  const text = 'f(a, sin) = max(a, sin)'
  assert.equal(radianCallsText(text, ownedNames(text, {})), text)
})

test('a stored radian value pasted in degree mode keeps its radians', async () => {
  const inserted = radianCallsText('sin(1)', ownedNames('', {}))
  assert.equal(
    (await calculate(inserted, {}, false, 'deg')).numeric,
    (await calculate('sin(1)', {}, false, 'rad')).numeric,
  )
})

test('a radian function pasted as a definition in degree mode keeps its radians', async () => {
  const { define } = await calculate(
    radianCallsText('f(x) = sin(x)', ownedNames('', {})),
    {},
    false,
    'deg',
  )
  assert.equal(
    (await calculate('f(1)', { f: define?.expr ?? '' }, false, 'deg')).numeric,
    (await calculate('sin(1)', {}, false, 'rad')).numeric,
  )
})

test('a decimal inverse degree function shows its number, not a decimal over pi', async () => {
  for (const input of ['asin(0.3)+1', 'sqrt(asin(0.3))', 'x*asin(0.3)', 'diff(asin(0.3)*x)']) {
    assert.doesNotMatch((await inDegrees(input)).symbolic, /pi/, input)
  }
  assert.equal((await inDegrees('asin(0.3)+1')).numeric, '18.457603123722')
})

test('an exact form keeps its pi in both modes', async () => {
  assert.equal((await inDegrees('pi/6')).symbolic, '1/6 * pi')
  assert.equal((await calculate('180*asin(3/10)/pi', {})).symbolic, '180asin(3/10)/pi')
})

test('acot of 0 in degree mode is 90', async () => {
  assert.equal((await inDegrees('acot(0)')).symbolic, '90')
  assert.equal((await inDegrees('acot(0)')).numeric, '90')
})

test('an error position in degree mode is the typed position, as in radian mode', async () => {
  for (const input of ['diff(sin(x)', 'sin(']) {
    const positionOf = async (angle: 'rad' | 'deg') => {
      try {
        await calculate(input, {}, false, angle)
      } catch (e) {
        return (e as { pos?: number }).pos
      }
      return undefined
    }
    assert.equal(await positionOf('deg'), await positionOf('rad'), input)
  }
})

test('a unit named sec keeps its meaning in degree mode', async () => {
  assert.deepEqual(await outcomeOf('90 sec to min', 'deg'), await outcomeOf('90 sec to min', 'rad'))
})

test('a degree solution typesets its folded roots, not a decimal over pi', async () => {
  assert.doesNotMatch((await inDegrees('sin(x)=0.5')).symbolicTex ?? '', /pi/)
  assert.doesNotMatch((await inDegrees('solve(sin(x)=0.5)')).symbolicTex ?? '', /pi/)
})

test('a decimal inverse in degrees typesets its number, as the symbolic text does', async () => {
  assert.doesNotMatch((await inDegrees('asin(0.3)+1')).symbolicTex ?? '', /pi/)
  assert.doesNotMatch((await inDegrees('x*asin(0.3)')).symbolicTex ?? '', /pi/)
})

test('an exact pi form still typesets its pi', async () => {
  assert.match((await calculate('180*asin(3/10)/pi', {})).symbolicTex ?? '', /pi/)
})

test('an inverse of a plain number in degrees is a number inside a product too', async () => {
  assert.equal((await inDegrees('expand(x*acot(0))')).symbolic, '90x')
  assert.equal((await inDegrees('factor(x^2-acot(0)^2)')).symbolic, '(x - 90) * (x + 90)')
  assert.equal((await inDegrees('factor(x^2-asec(1)^2)')).symbolic, 'x^2')
})

test('factor and expand in degree mode give the degree values', async () => {
  assert.equal((await inDegrees('factor(x^2-asin(0.5)^2)')).symbolic, '(x - 30) * (x + 30)')
  assert.equal((await inDegrees('factor(asin(0.5)*x^2-asin(0.5))')).symbolic, '30(x - 1) * (x + 1)')
})

test('a factor or expand result in degree mode has no decimal over pi in its TeX', async () => {
  assert.doesNotMatch((await inDegrees('factor(x^2-asin(0.5)^2)')).symbolicTex ?? '', /pi|arcsin/)
  assert.doesNotMatch((await inDegrees('expand(x*asin(0.3))')).symbolicTex ?? '', /pi/)
})

test('a factor or expand result in degree mode pastes back to the same value', async () => {
  for (const [input, original] of [
    ['factor(sin(x)^2-1)', 'sin(x)^2-1'],
    ['expand((sin(x)+1)^2)', '(sin(x)+1)^2'],
    ['factor(x^2-sin(30)^2)', 'x^2-sin(30)^2'],
  ] as const) {
    const pasted = radianCallsText((await inDegrees(input)).symbolic, ownedNames('', {}))
    const scope = { x: '40' }
    assert.equal(
      (await calculate(pasted, scope, false, 'deg')).numeric,
      (await calculate(original, scope, false, 'deg')).numeric,
      input,
    )
  }
})

test('a fraction taken from a list of fractions shows as that fraction', async () => {
  assert.equal((await calculate('fraction([1/2,1/3])[2]', {})).numeric, '1/3')
})

/** What a calculation shows, or the message it fails with, so two inputs compare as one value. */
async function resultOf(input: string, store = false) {
  try {
    const result = await calculate(input, {}, store)
    return { symbolic: result.symbolic, numeric: result.numeric, define: result.define ?? null }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

const FRACTION_PAIRS: readonly (readonly [string, string, boolean])[] = [
  ['integrate(fraction(1,3)*x,x,0,1)', 'integrate((1/3)*x,x,0,1)', false],
  ['integrate(fraction(x,3),x)', 'integrate(x/3,x)', false],
  ['integrate(bignumber(2)*x,x,0,1)', 'integrate(2*x,x,0,1)', false],
  ['x+fraction(1,3)=1', 'x+1/3=1', true],
  ['x+fraction(2)=5', 'x+2=5', true],
  ['x+bignumber(1)=3', 'x+1=3', true],
  ['x^fraction(1,3)=-2', 'x^(1/3)=-2', true],
  ['(x+fraction(1,3))^(2/3)=4', '(x+1/3)^(2/3)=4', false],
  ['(-8)^fraction(1,3)', '(-8)^(1/3)', false],
  ['(-8)^fraction(2,3)', '(-8)^(2/3)', false],
  ['bignumber(-8)^(1/3)', '(-8)^(1/3)', false],
]

for (const [fractionForm, slashForm, store] of FRACTION_PAIRS)
  test(`${fractionForm} gives the same outcome as ${slashForm}`, async () => {
    assert.deepEqual(await resultOf(fractionForm, store), await resultOf(slashForm, store))
  })

test('a solved equation with fraction(1,3) stores x as 2/3 in its define', async () => {
  assert.deepEqual((await calculate('x+fraction(1,3)=1', {}, true)).define, {
    name: 'x',
    expr: '2 / 3',
  })
})

test('a fraction power keeps its one real root, as the slash form does', async () => {
  assert.equal((await calculate('(x+fraction(1,3))^(2/3)=4', {})).symbolic, 'x = 23/3')
})

test('a user function named fraction keeps its own meaning in an equation', async () => {
  assert.equal(
    (await calculate('x+fraction(1)=3', { fraction: 'fraction(t) = 2t' })).symbolic,
    'x = 1',
  )
})

test('a fraction power with no real root is refused and stores nothing, as the slash form is', async () => {
  assert.match((await resultOf('x^fraction(1,3)=-2', true)).error ?? '', /Can't solve for x/)
  assert.equal((await resultOf('x^fraction(1,3)=-2', true)).define, undefined)
})

test('a fraction power of a negative base gives the same value as the slash form', async () => {
  const [fractionForm, slashForm] = await Promise.all(
    ['f(x) = x^fraction(1,3)', 'f(x) = x^(1/3)'].map(
      async (definition) => await calculate('f(-8)', { f: definition }),
    ),
  )
  assert.deepEqual(
    { symbolic: fractionForm.symbolic, numeric: fractionForm.numeric },
    { symbolic: slashForm.symbolic, numeric: slashForm.numeric },
  )
})

test('an equation with no unknown compares fractions exactly', async () => {
  const sides = 'fraction(1,3)=fraction(3333333333333,10000000000000)'
  assert.equal((await calculate(sides, {})).symbolic, 'false')
  assert.equal((await calculate(`solve(${sides})`, {})).symbolic, 'false')
})

test('a text argument to fraction is refused and stores nothing', async () => {
  assert.ok((await resultOf('x+fraction("1/3")=1', true)).error)
})

test('a base prefix with no digits after it is an error with a hint', async () => {
  for (const input of ['0b', '0x', '0o', '1+0b']) {
    await assert.rejects(
      async () => await calculate(input, {}),
      (e: Error & { hint?: string }) =>
        /needs digits after its prefix/.test(e.message) && /0b101, 0xff or 0o17/.test(e.hint ?? ''),
      input,
    )
  }
})

test('a digit outside its base is an error that quotes the number', async () => {
  await assert.rejects(
    async () => await calculate('0b2', {}),
    (e: Error & { hint?: string }) =>
      e.message === '"0b2" is not a valid binary number' && !!e.hint,
  )
})

test('a bit size the value does not fit is an error with a hint that works', async () => {
  for (const input of ['0b1i', '0x1ffi8']) {
    await assert.rejects(
      async () => await calculate(input, {}),
      (e: Error & { hint?: string }) =>
        /does not fit its bit size/.test(e.message) && /0xffi16/.test(e.hint ?? ''),
      input,
    )
  }
  await assert.doesNotReject(async () => await calculate('0xffi16', {}))
  await assert.doesNotReject(async () => await calculate('0b1 * i', {}))
})

test('a decimal point with a bit size is an error with a hint that works', async () => {
  await assert.rejects(
    async () => await calculate('0b1.1i8', {}),
    (e: Error & { hint?: string }) => /can't be read as a number/.test(e.message) && !!e.hint,
  )
  await assert.doesNotReject(async () => await calculate('0b1.1', {}))
  await assert.doesNotReject(async () => await calculate('0b11i8', {}))
})

test('number of text is an error that quotes the text, with a hint', async () => {
  await assert.rejects(
    async () => await calculate('number("abc")', {}),
    (e: Error & { hint?: string }) =>
      e.message === '"abc" is not a number' && /number\(0xff\)/.test(e.hint ?? ''),
  )
})

test('log10 of a free variable keeps base 10 in its symbolic text', async () => {
  const { symbolic } = await calculate('log10(x)+1', {})
  assert.equal(evaluate(symbolic, { x: 100 }), 3)
})

test('log10 of a free variable keeps base 10 in its TeX', async () => {
  assert.ok((await calculate('log10(x)', {})).symbolicTex.includes('\\log_{10}'))
})

test('the antiderivative of x*log10(x) keeps base 10 in its symbolic text and its TeX', async () => {
  const { symbolic, symbolicTex } = await calculate('integrate(x*log10(x),x)', {})
  const slope = (evaluate(symbolic, { x: 2.0001 }) - evaluate(symbolic, { x: 1.9999 })) / 0.0002
  assert.ok(Math.abs(slope - 2 * Math.log10(2)) < 1e-6, symbolic)
  assert.ok(symbolicTex.includes('\\log_{10}'), symbolicTex)
})

test('20*log10(P/P0) keeps base 10 in its symbolic text and its TeX', async () => {
  const { symbolic, symbolicTex } = await calculate('20*log10(P/P0)', {})
  assert.equal(evaluate(symbolic, { P: 100, P0: 1 }), 40)
  assert.ok(symbolicTex.includes('\\log_{10}'), symbolicTex)
})

test('20*log10(V/0.775) keeps base 10 in its symbolic text', async () => {
  const { symbolic, symbolicTex } = await calculate('20*log10(V/0.775)', {})
  assert.ok(Math.abs(evaluate(symbolic, { V: 7.75 }) - 20) < 1e-9, symbolic)
  assert.ok(symbolicTex.includes('\\log_{10}'), symbolicTex)
})

test('10*log10(P/0.001) keeps base 10 in its symbolic text', async () => {
  const { symbolic } = await calculate('10*log10(P/0.001)', {})
  assert.ok(Math.abs(evaluate(symbolic, { P: 0.1 }) - 20) < 1e-9, symbolic)
})

test('a log10 beside an unknown function keeps base 10 in its symbolic text and TeX', async () => {
  const { symbolic, symbolicTex } = await calculate('foo(x)+log10(x)', {})
  assert.ok(symbolic.includes('log(x, 10)'), symbolic)
  assert.ok(symbolicTex.includes('\\log_{10}'), symbolicTex)
})

test('the antiderivative of 2.5*4*x*log10(x) keeps base 10 in its symbolic text', async () => {
  const { symbolic } = await calculate('integrate(2.5*4*x*log10(x),x)', {})
  const slope = (evaluate(symbolic, { x: 2.0001 }) - evaluate(symbolic, { x: 1.9999 })) / 0.0002
  assert.ok(Math.abs(slope - 10 * 2 * Math.log10(2)) < 1e-6, symbolic)
})
