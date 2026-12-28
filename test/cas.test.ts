import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluate } from '../src/math.ts'
import { calculate, restore, typesetInput } from '../src/engine.ts'
import { maskCode, maskForSplitting } from '../src/cas.ts'

const failure = async (input: string, vars: Record<string, string> = {}) => {
  try {
    await calculate(input, vars)
  } catch (e) {
    return e as Error & { hint?: string; pos?: number }
  }
  assert.fail(`${input} should throw`)
}

test('diff differentiates in the variable it is given, with symbols left free', async () => {
  assert.equal((await calculate('diff(x^2)', {})).symbolic, '2x')
  assert.equal((await calculate('diff(a*x^2, x)', {})).symbolic, '2a * x')
})

test('diff of a constant is zero in x', async () => {
  const shown = await calculate('diff(3)', {})
  assert.equal(shown.symbolic, '0')
  assert.equal(shown.numeric, '0')
})

test('an indefinite integral has no + C and no numeric value', async () => {
  const shown = await calculate('integrate(x)', {})
  assert.equal(shown.symbolic, '1/2 * x^2')
  assert.equal(shown.numeric, '')
})

test('a definite integral gives the exact result and its value', async () => {
  const shown = await calculate('integrate(x^2, 0, 1)', {})
  assert.equal(shown.symbolic, '1/3')
  assert.equal(shown.numeric, '0.333333333333')
})

test('a definite integral takes the variable as its fourth argument', async () => {
  assert.equal((await calculate('integrate(x^2, x, 0, 1)', {})).symbolic, '1/3')
})

test('a definite integral to Infinity is read as an improper integral', async () => {
  assert.equal((await calculate('integrate(1/x^2, x, 1, Infinity)', {})).symbolic, '1')
})

test('a divergent integral is refused, not given a value', async () => {
  await assert.rejects(
    async () => await calculate('integrate(1/x^2, x, 0, 1)', {}),
    /Can't find the integral/,
  )
})

test('an antiderivative is checked, so 1/x/x and 1/(x*x) give -1/x, not 2 ln|x|', async () => {
  assert.equal((await calculate('integrate(1/x/x)', {})).symbolic, '-1/x')
  assert.equal((await calculate('integrate(1/(x*x))', {})).symbolic, '-1/x')
  assert.equal((await calculate('integrate(1/x*1/x)', {})).symbolic, '-1/x')
})

test('a definite integral of 1/(x*x) from 1 to 2 is 1/2', async () => {
  assert.equal((await calculate('integrate(1/(x*x), x, 1, 2)', {})).numeric, '0.5')
})

test('a divergent integral through a singularity is refused, not given a finite value', async () => {
  await assert.rejects(
    async () => await calculate('integrate(e^(1/x)/x^2, x, -1, 1)', {}),
    /Can't find the integral/,
  )
  await assert.rejects(
    async () => await calculate('integrate(1/(x^2*(1+e^(1/x))), x, -1, 1)', {}),
    /Can't find the integral/,
  )
})

test('a Gaussian over the whole line is sqrt(pi)', async () => {
  const shown = await calculate('integrate(e^(-x^2), x, -Infinity, Infinity)', {})
  assert.equal(shown.symbolic, 'sqrt(pi)')
  assert.ok(Math.abs(Number(shown.numeric) - Math.sqrt(Math.PI)) < 1e-9)
})

test('a unit-named unknown is the variable, so diff(t^2) is 2t', async () => {
  assert.equal((await calculate('diff(t^2)', {})).symbolic, '2t')
})

test('a bare letter multiplied by a number is the variable, so diff(3m) is 3', async () => {
  assert.equal((await calculate('diff(3m)', {})).symbolic, '3')
})

test('a unit written with @ is refused in diff, and the hint names it', async () => {
  assert.match((await failure('diff(3 @m)')).message, /Units can't be used in diff/)
  assert.match((await failure('diff(3 @m)')).hint ?? '', /Remove @m/)
})

test('a constant is refused as the variable', async () => {
  assert.match((await failure('diff(e^x, e)')).message, /constant/)
  assert.match((await failure('diff(pi*x, pi)')).message, /constant/)
})

test('a function the engine does not know is refused, not substituted', async () => {
  assert.match((await failure('limit(sign(x), x, 0)')).message, /Can't find the limit/)
  assert.match((await failure('limit(round(x), x, 0)')).message, /Can't find the limit/)
  assert.match((await failure('limit(foo(x), x, 0)')).message, /Can't find the limit/)
})

test('diff keeps math.js differences of lists, however the list is reached', async () => {
  const cases: [string, Record<string, string>, string][] = [
    ['diff(2*[1, 4, 9])', {}, '[6, 10]'],
    ['diff(([1, 4, 9]))', {}, '[3, 5]'],
    ['diff(diff([1, 4, 9]))', {}, '[2]'],
    ['diff(sort([3, 1, 7]))', {}, '[2, 4]'],
    ['diff(2*v)', { v: '[1, 4, 9]' }, '[6, 10]'],
    ['diff(v)', { v: '2 * [1, 4, 9]' }, '[6, 10]'],
    ['diff(g(2))', { g: 'g(x) = [x, x^2]' }, '[2]'],
    ["diff([1, 4, 9]')", {}, '[3, 5]'],
  ]
  for (const [input, vars, numeric] of cases)
    assert.equal((await calculate(input, vars)).numeric, numeric, input)
})

test('a command inside a comment is not run', async () => {
  assert.equal((await calculate('2+2 # solve(x)', {})).numeric, '4')
})

test('a command written right after a number is still a command', async () => {
  assert.match((await failure('2integrate(x)')).hint ?? '', /by itself/)
  assert.match((await failure('2diff(x^2)')).hint ?? '', /by itself/)
  assert.match((await failure('3solve(x=2)')).message, /solve must stand alone/)
})

test('units are refused in a calculus command', async () => {
  assert.match((await failure('diff(x cm)')).message, /Units/)
})

test('a name with an underscore keeps its name in the result and in ans', async () => {
  assert.equal((await calculate('diff(x_1^2)', {})).symbolic, '2x_1')
  assert.equal((await calculate('diff(x_1^2)', {})).ans, '2x_1')
})

test('a function name must be called, wherever it is used', async () => {
  const vars = { f: 'f(x) = x^2' }
  assert.match((await failure('diff(2f)', vars)).message, /function/)
  assert.match((await failure('diff(x, f)', vars)).message, /function/)
})

test('solve solves for a unit-named unknown', async () => {
  assert.equal((await calculate('solve(t^2 = 4)', {})).symbolic, 't in {2, -2}')
  assert.equal((await calculate('solve(t = 2)', {})).symbolic, 't = 2')
})

test('solve refuses an equation it cannot check, with a hint', async () => {
  for (const input of [
    'solve(2 cm = 3 s)',
    'solve(foo(2) = 3)',
    'solve("a" = 2)',
    'solve(2 = [1, 2])',
  ])
    assert.ok((await failure(input)).hint, input)
})

test('the root -a of (x^2-a^2)/(x-a) = 0 is shown; it is a solution wherever a is not 0', async () => {
  assert.equal((await calculate('solve((x^2-a^2)/(x-a) = 0, x)', {})).symbolic, 'x = -a')
})

test('a parametric root that divides by the unknown keeps its root', async () => {
  assert.equal((await calculate('solve(x/a = 2, x)', {})).symbolic, 'x = 2a')
  assert.equal((await calculate('solve(a/x = 2, x)', {})).symbolic, 'x = 1/2 * a')
  assert.equal((await calculate('solve(x*log(a) = 1, x)', {})).symbolic, 'x = 1/log(a)')
})

test('both roots of x+a/x = 2 are kept, not only the one with the root sign', async () => {
  assert.equal(
    (await calculate('solve(x+a/x = 2, x)', {})).symbolic,
    'x in {sqrt(-a + 1) + 1, -sqrt(-a + 1) + 1}',
  )
})

test('the real cube root of x^3/a = a is kept', async () => {
  assert.ok((await calculate('solve(x^3/a = a, x)', {})).symbolic.includes('a^(2/3)'))
})

test('results use math.js names for abs, ln and roots, so ans can use them', async () => {
  assert.equal((await calculate('integrate(1/x)', {})).symbolic, 'log(abs(x))')
  assert.equal((await calculate('integrate(1/x)', {})).ans, 'log(abs(x))')
  assert.equal((await calculate('diff(x^(4/3))', {})).symbolic, '4/3 * x^(1/3)')
  assert.equal((await calculate('integrate(x^(-2/3))', {})).symbolic, '3x^(1/3)')
  assert.equal((await calculate('integrate(x^(-2/3))', {})).ans, '3x^(1/3)')
})

test('a result math.js cannot evaluate has no ans', async () => {
  assert.equal((await calculate('integrate(e^(x^2))', {})).ans, '')
})

test('ln is read as the natural logarithm', async () => {
  assert.equal((await calculate('diff(ln(x))', {})).symbolic, '1/x')
})

test('an ans that cannot be used says so', async () => {
  await assert.rejects(async () => await calculate('ans*2', { ans: '' }), /can't be used as ans/)
})

test('a limit at infinity gets the time it takes, so sqrt(x^2+x)-x gives 1/2', async () => {
  assert.equal((await calculate('limit(sqrt(x^2+x)-x, x, Infinity)', {})).symbolic, '1/2')
})

test('a limit gives its value at the point', async () => {
  assert.equal((await calculate('limit(sin(x)/x, x, 0)', {})).symbolic, '1')
  assert.equal((await calculate('limit(x^2, x, 2)', {})).numeric, '4')
})

test('a limit at Infinity or inf gives the infinite value', async () => {
  assert.equal((await calculate('limit(x^2, x, Infinity)', {})).symbolic, 'Infinity')
  assert.equal((await calculate('limit(x^3, x, inf)', {})).symbolic, 'Infinity')
  assert.equal((await calculate('limit(x^3, x, -Infinity)', {})).symbolic, '-Infinity')
})

test('x*(pi/2-atan(x)) has the limit 1 at Infinity and inf', async () => {
  assert.equal((await calculate('limit(x*(pi/2-atan(x)),x,Infinity)', {})).symbolic, '1')
  assert.equal((await calculate('limit(x*(pi/2-atan(x)),x,inf)', {})).symbolic, '1')
})

test('atan(x)^x has the limit Infinity at Infinity', async () => {
  assert.equal((await calculate('limit(atan(x)^x,x,Infinity)', {})).symbolic, 'Infinity')
})

test('a limit that does not exist is an error, not the value at a point it misses', async () => {
  const error = await failure('limit(1/x, x, 0)')
  assert.match(error.message, /Can't find the limit/)
  assert.match(error.hint ?? '', /limit\(sin\(x\)\/x, x, 0\)/)
  await assert.rejects(
    async () => await calculate('limit(abs(x)/x, x, 0)', {}),
    /Can't find the limit/,
  )
})

test('solve lists the roots of an equation, or of an expression equal to zero', async () => {
  const shown = await calculate('solve(x^2 = 4)', {})
  assert.equal(shown.kind, 'eq')
  assert.equal(shown.symbolic, 'x in {2, -2}')
  assert.equal((await calculate('solve(x^2 - 4)', {})).symbolic, 'x in {2, -2}')
})

test('solve sets no ans and stores no solution', async () => {
  const shown = await calculate('solve(x+2 = 4)', {}, true)
  assert.equal(shown.ans, undefined)
  assert.deepEqual(shown.define, { name: 'x', expr: '2' })
})

test('solve with an explicit variable keeps other unknowns as parameters, unstored', async () => {
  const shown = await calculate('solve(a*x = 2, x)', {}, true)
  assert.equal(shown.symbolic, 'x = 2/a')
  assert.equal(shown.define, undefined)
})

test('a defined x stays the variable when the written expression has x', async () => {
  assert.equal((await calculate('diff(x^2+1)', { x: '2 / b' })).symbolic, '2x')
  assert.equal((await calculate('limit(sin(x)/x, 0)', { x: '2 / b' })).symbolic, '1')
  assert.equal((await calculate('solve(x^2 = 4)', { x: '2 / b' })).symbolic, 'x in {2, -2}')
  assert.equal((await calculate('solve(4 = x^2)', { x: '2 / b' })).symbolic, 'x in {2, -2}')
  assert.equal((await calculate('integrate(x^2)', { x: '2 / b' })).symbolic, '1/3 * x^3')
})

test('a name defined from x is still inferred when the written expression has no x', async () => {
  assert.equal((await calculate('diff(y)', { y: 'x^2' })).symbolic, '2x')
})

test('an x inside a defined name is the same free variable as the one written', async () => {
  assert.equal((await calculate('diff(g*x)', { g: 'x*2', x: '2 / b' })).symbolic, '4x')
  assert.equal((await calculate('diff(h(2)*x)', { h: 'h(t) = x*t', x: '2 / b' })).symbolic, '4x')
})

test('solve takes the one other undefined name as the unknown when x has a value', async () => {
  assert.equal((await calculate('solve(y = x+1)', { x: '4' })).symbolic, 'y = 5')
  assert.equal((await calculate('solve(t = x)', { x: '4' })).symbolic, 't = 4')
  assert.equal((await calculate('solve(q^2 = x)', { x: '4' })).symbolic, 'q in {2, -2}')
})

test('solve with x undefined still solves for x', async () => {
  assert.equal((await calculate('solve(y = x+1)', {})).symbolic, 'x = y - 1')
})

test('diff of a*x without naming x differentiates in x', async () => {
  assert.equal((await calculate('diff(a*x)', {})).symbolic, 'a')
})

test('solve of a*x = 2 without naming x solves for x', async () => {
  assert.equal((await calculate('solve(a*x = 2)', {})).symbolic, 'x = 2/a')
})

test('a bare letter beside x is not a unit, so diff(x*t) is the derivative in x', async () => {
  assert.equal((await calculate('diff(x*t)', {})).symbolic, 't')
})

test('a variable with a value is still the one a command works in', async () => {
  assert.equal((await calculate('diff(x^2)', { x: '3' })).symbolic, '2x')
  assert.equal((await calculate('solve(x^2 = 4)', { x: '3' })).symbolic, 'x in {2, -2}')
})

test('other defined names are expanded before a command works', async () => {
  assert.equal((await calculate('diff(a*x)', { a: '3' })).symbolic, '3')
})

test('a user function is expanded inside a command', async () => {
  assert.equal((await calculate('diff(f(x))', { f: 'f(x) = x^2' })).symbolic, '2x')
})

test('a bare user function is refused with the call to write', async () => {
  const error = await failure('diff(f)', { f: 'f(x) = x^2' })
  assert.match(error.hint ?? '', /diff\(f\(x\)\)/)
})

test('a command with several unknowns names them and shows how to give the variable', async () => {
  const error = await failure('diff(a*b)')
  assert.match(error.message, /a, b/)
  assert.match(error.hint ?? '', /diff\(a\*x, x\)/)
})

test('solve with several unknowns asks for the variable too', async () => {
  assert.match((await failure('solve(a*b = 2)')).hint ?? '', /solve\(a\*x = 2, x\)/)
})

test('a wrong number of arguments gives the usage', async () => {
  assert.match((await failure('diff(x, x, x)')).hint ?? '', /diff\(expr \[, var\]\)/)
  assert.match((await failure('limit(x)')).hint ?? '', /limit\(expr, \[var,\] point\)/)
})

test('an empty argument is refused with the usage, not read as a missing value', async () => {
  const error = await failure('limit(x, x, )')
  assert.match(error.message, /Missing argument/)
  assert.match(error.hint ?? '', /limit\(expr, \[var,\] point\)/)
})

test('the variable must be a name', async () => {
  assert.match((await failure('diff(x^2, 3)')).hint ?? '', /variable/)
})

test('an unsolved integral is an error with a hint, never the raw engine result', async () => {
  const error = await failure('integrate(f(x), x)')
  assert.match(error.message, /Can't find the integral/)
  assert.match(error.hint ?? '', /integrate/)
})

test('an undefined definite integral is an error', async () => {
  await assert.rejects(
    async () => await calculate('integrate(1/x, x, -1, 1)', {}),
    /Can't find the integral/,
  )
})

test('a command used inside a larger expression must stand alone', async () => {
  assert.match((await failure('2*integrate(x)')).hint ?? '', /by itself/)
  assert.match((await failure('diff(integrate(x))')).message, /integrate must stand alone/)
})

test('a command on the right of a definition must stand alone', async () => {
  assert.match((await failure('a = diff(x^2)')).message, /diff must stand alone/)
})

test('a user function named like a command still defines and calls as before', async () => {
  assert.equal((await calculate('solve(x) = x^2 - 4', {})).define?.name, 'solve')
  assert.equal((await calculate('solve(2)', { solve: 'solve(x) = x^2 - 4' })).symbolic, '0')
})

test('diff of a list keeps math.js differences', async () => {
  assert.equal((await calculate('diff([1, 4, 9])', {})).numeric, '[3, 5]')
  assert.equal((await calculate('diff(v)', { v: '[1, 4, 9]' })).numeric, '[3, 5]')
})

test('a syntax error inside a command points into the full input', async () => {
  assert.equal((await failure('diff(2 + *3)')).pos, 9)
})

test('a command result keeps its exact text as ans', async () => {
  assert.equal((await calculate('diff(x^2)', {})).ans, '2x')
  assert.equal((await calculate('integrate(x^2, 0, 1)', {})).ans, '1/3')
})

test('an infinite result is kept as ans in a form math.js reads', async () => {
  assert.equal((await calculate('limit(x^2, x, Infinity)', {})).ans, 'Infinity')
})

test('typesetting a command shows it as math without evaluating it', () => {
  assert.equal(
    typesetInput('diff(x^2)', {}),
    '\\frac{\\mathrm{d}}{\\mathrm{d}x}\\left({ x}^{2}\\right)',
  )
  assert.equal(typesetInput('integrate(x^2, 0, 1)', {}), '\\int_{0}^{1} { x}^{2}\\,\\mathrm{d}x')
  assert.equal(typesetInput('integrate(x^2)', {}), '\\int { x}^{2}\\,\\mathrm{d}x')
  assert.match(typesetInput('limit(sin(x)/x, x, 0)', {}), /^\\lim_\{x \\to 0\}/)
  assert.equal(typesetInput('solve(x^2 = 4)', {}), '{ x}^{2} = 4')
})

test('the inputTex of a command result is its typeset form', async () => {
  assert.equal((await calculate('integrate(x^2)', {})).inputTex, typesetInput('integrate(x^2)', {}))
})

test('an antiderivative is checked where the integrand is defined, so sqrt(x-10) is integrated', async () => {
  assert.notEqual((await calculate('integrate(sqrt(x-10), x)', {})).symbolic, '')
})

test('an antiderivative is checked on the side of a domain it lies on, so sqrt(-x-10) is integrated', async () => {
  assert.notEqual((await calculate('integrate(sqrt(-x-10), x)', {})).symbolic, '')
})

test('an antiderivative is checked far from zero, so ln(x-100) is integrated', async () => {
  assert.notEqual((await calculate('integrate(ln(x-100), x)', {})).symbolic, '')
})

test('a string before the command makes it not stand alone', async () => {
  assert.match((await failure('"hello" diff(x^2)')).message, /must stand alone/)
})

test('a string after the command makes it not stand alone', async () => {
  assert.match((await failure('diff(x^2) "hello"')).message, /must stand alone/)
})

test('a trailing comment after the command is still allowed', async () => {
  assert.equal((await calculate('diff(x^2) # the derivative', {})).symbolic, '2x')
})

const between = async (input: string, from: number, to: number) => {
  const { symbolic } = await calculate(input, {})
  return evaluate(symbolic, { x: to }) - evaluate(symbolic, { x: from })
}

test('an antiderivative with a shifted domain is checked, so sqrt(x-1000) gives its value', async () => {
  // the integral of sqrt(u) from 1 to 2 with u = x - 1000
  assert.ok(
    Math.abs((await between('integrate(sqrt(x-1000), x)', 1001, 1002)) - 1.2189514164974602) < 1e-6,
  )
})

test('an antiderivative with a shifted domain is checked, so ln(x-5000) gives its value', async () => {
  // the integral of ln(u) from 1 to 2 with u = x - 5000
  assert.ok(
    Math.abs((await between('integrate(ln(x-5000), x)', 5001, 5002)) - (2 * Math.log(2) - 1)) <
      1e-6,
  )
})

test('an antiderivative with a shifted domain on the left is checked, so sqrt(-x-1000) gives its value', async () => {
  // the integral of sqrt(-x-1000) from -1002 to -1001, the same as sqrt(u) from 1 to 2
  assert.ok(
    Math.abs((await between('integrate(sqrt(-x-1000), x)', -1002, -1001)) - 1.2189514164974602) <
      1e-6,
  )
})

const plotOf = async (input: string, vars: Record<string, string> = {}) =>
  (await calculate(input, vars)).plot

test('diff plots the expression and its derivative, in x', async () => {
  assert.deepEqual(await plotOf('diff(x^2)'), ['x ^ 2', '2 * x'])
})

test('diff in another variable plots both renamed to x', async () => {
  assert.deepEqual(await plotOf('diff(t^2, t)'), ['x ^ 2', '2 * x'])
})

test('a plot uses the value a name had when the result was computed', async () => {
  assert.deepEqual(await plotOf('diff(a*x)', { a: '2' }), ['2 * x', '2'])
})

test('a plot is not offered when x is already a name beside the variable', async () => {
  assert.equal(await plotOf('diff(x*t, t)'), undefined)
})

test('a plot is not offered while another name is still free', async () => {
  assert.equal(await plotOf('diff(a*x)'), undefined)
})

test('a definite integral plots only the integrand', async () => {
  assert.deepEqual(await plotOf('integrate(x^2, 0, 1)'), ['x ^ 2'])
})

test('an indefinite integral plots the integrand and its antiderivative', async () => {
  assert.deepEqual(await plotOf('integrate(x^2)'), ['x ^ 2', '1 / 3 * x ^ 3'])
})

test('a limit plots only the expression', async () => {
  assert.deepEqual(await plotOf('limit(sin(t)/t, t, 0)'), ['sin(x) / x'])
})

test('solve plots both sides of the equation', async () => {
  assert.deepEqual(await plotOf('solve(x^2 = 4)'), ['x ^ 2', '4'])
})

test('solve plots only the left side when the right side is 0', async () => {
  assert.deepEqual(await plotOf('solve(x^2 - 4 = 0)'), ['x ^ 2 - 4'])
})

test('solve renames its variable to x', async () => {
  assert.deepEqual(await plotOf('solve(y^2 = 4, y)'), ['x ^ 2', '4'])
})

test('an equation with a side that cannot be plotted is not plotted at all', async () => {
  assert.equal(await plotOf('solve(a*x = 2, x)'), undefined)
})

test('a derivative with a negative constant is written with a minus', async () => {
  assert.deepEqual(await plotOf('diff(x^3 - 2*x)'), ['x ^ 3 - 2 * x', '3 * x ^ 2 - 2'])
})

test('ln is plotted as ln, which math.js reads as the natural log', async () => {
  assert.deepEqual(await plotOf('diff(ln(x))'), ['ln(x)', '1 / x'])
})

test('a diff whose expression cannot be plotted is not plotted, even if its derivative can', async () => {
  assert.equal(await plotOf('diff(a + x)'), undefined)
})

test('a check with no unknown is not plotted', async () => {
  assert.equal(await plotOf('solve(2+2 = 4)'), undefined)
})

test('an expression that is not a command is not plotted', async () => {
  assert.equal(await plotOf('x^2 + 1'), undefined)
})

test('a malformed saved plot is dropped and its entry kept', () => {
  const entry = { input: 'diff(a*x)', inputTex: '', numeric: '', symbolic: '2', symbolicTex: '2' }
  const plotOfSaved = (plot: unknown) => restore({ history: [{ ...entry, plot }] }).history
  assert.deepEqual(plotOfSaved(['a * x']), [entry])
  assert.deepEqual(plotOfSaved([]), [entry])
  assert.deepEqual(plotOfSaved(['2 * x']), [{ ...entry, plot: ['2 * x'] }])
})

test('a constant in a plot is written as its value, so a name defined later cannot change it', async () => {
  assert.deepEqual(await plotOf('limit(pi*t, t, 1)'), ['3.141592653589793 * x'])
})

test('a plot that is just x is bracketed, so a function named x defined later does not take its place', async () => {
  assert.deepEqual(await plotOf('solve(t = 2, t)'), ['(x)', '2'])
})

test('factor factors a polynomial in its variable', async () => {
  assert.equal((await calculate('factor(x^2-1)', {})).symbolic, '(x - 1) * (x + 1)')
})

test('factor keeps an irreducible polynomial as it is', async () => {
  assert.equal((await calculate('factor(x^2+1)', {})).symbolic, 'x^2 + 1')
})

test('factor takes out a common factor and keeps the other names free', async () => {
  assert.equal((await calculate('factor(a*x+a*y)', {})).symbolic, 'a * (x + y)')
})

test('factor works with several names and no x, such as a difference of squares', async () => {
  assert.equal((await calculate('factor(a^2-b^2)', {})).symbolic, '(a + b) * (a - b)')
})

test('factor of a float polynomial gives its float factors', async () => {
  assert.equal((await calculate('factor(x^2-0.25)', {})).symbolic, '(x - 0.5) * (x + 0.5)')
})

test('factor keeps x free when x has a value', async () => {
  assert.equal((await calculate('factor(x^2-1)', { x: '3' })).symbolic, '(x - 1) * (x + 1)')
})

test('factor of a function of x uses the function', async () => {
  assert.equal(
    (await calculate('factor(f(x))', { f: 'f(x) = x^2-1' })).symbolic,
    '(x - 1) * (x + 1)',
  )
})

test('expand multiplies out a power', async () => {
  assert.equal((await calculate('expand((x+1)^3)', {})).symbolic, 'x^3 + 3x^2 + 3x + 1')
})

test('expand keeps the other names free', async () => {
  assert.equal((await calculate('expand(a*(x+y))', {})).symbolic, 'a * x + a * y')
})

test('expand multiplies out and collects like terms', async () => {
  assert.equal((await calculate('expand((x+1)^2 - 1)', {})).symbolic, 'x^2 + 2x')
})

test('factor and expand give no numeric value while a variable is free', async () => {
  assert.equal((await calculate('factor(x^2-1)', {})).numeric, '')
  assert.equal((await calculate('expand((x+1)^2)', {})).numeric, '')
})

test('factor and expand results are stored in ans', async () => {
  assert.equal((await calculate('factor(x^2-1)', {})).ans, '(x - 1) * (x + 1)')
})

test('a factored result reads back as input that gives the same value', async () => {
  const { symbolic } = await calculate('factor(x^2-1)', {})
  assert.equal((await calculate(symbolic, { x: '3' })).numeric, '8')
})

test('factor of an expression with no variable is refused, with an example', async () => {
  const error = await failure('factor(60)')
  assert.match(error.message, /factor needs a variable/)
  assert.match(error.hint ?? '', /factor\(x\^2-1\)/)
})

test('expand of an expression with no variable is refused, not echoed', async () => {
  const error = await failure('expand((2+3)^2)')
  assert.match(error.message, /expand needs a variable/)
  assert.match(error.hint ?? '', /expand\(\(x\+1\)\^2\)/)
})

test('factor of a name defined as a value is refused as having no variable', async () => {
  assert.match((await failure('factor(k)', { k: '3' })).message, /factor needs a variable/)
})

test('factor of a list is refused with a hint', async () => {
  assert.match((await failure('factor([x, 1])')).message, /Can't factor a list or text/)
})

test('expand of a list is refused with a hint', async () => {
  assert.match((await failure('expand([x, 1])')).message, /Can't expand a list or text/)
})

test('factor refuses a unit, as diff does', async () => {
  assert.match((await failure('factor(x^2-1 @m)')).message, /Units can't be used in factor/)
})

test('factor of a single name gives that name', async () => {
  assert.equal((await calculate('factor(x)', {})).symbolic, 'x')
})

test('factor of a unit-named variable works like diff does', async () => {
  assert.equal((await calculate('factor(t^2-1)', {})).symbolic, '(t - 1) * (t + 1)')
})

test('a user function named factor is called, not the command', async () => {
  assert.equal((await calculate('factor(3)', { factor: 'factor(a) = a^2' })).numeric, '9')
})

test('a user function named expand is called, not the command', async () => {
  assert.equal((await calculate('expand(3)', { expand: 'expand(a) = a+1' })).numeric, '4')
})

test('factor with two arguments is refused with its usage', async () => {
  const error = await failure('factor(x, x)')
  assert.match(error.message, /Wrong number of arguments for factor/)
  assert.match(error.hint ?? '', /factor\(expr\)/)
})

test('expand with no argument is refused with its usage', async () => {
  assert.match((await failure('expand()')).message, /Missing argument in expand|Wrong number/)
})

test('factor of a zero product is 0, not the product left unsimplified', async () => {
  for (const input of ['factor(0*x)', 'factor(0*x^2)', 'factor(0*(x+1))']) {
    const shown = await calculate(input, {})
    assert.equal(shown.symbolic, '0', input)
    assert.equal(shown.numeric, '0', input)
  }
})

test('factor of a name that is zero is 0', async () => {
  assert.equal((await calculate('factor(k*x)', { k: '0' })).symbolic, '0')
})

test('expand of a zero product is 0', async () => {
  assert.equal((await calculate('expand(0*(x+1))', {})).symbolic, '0')
})

test('factor of a float polynomial takes out its float leading coefficient', async () => {
  assert.equal((await calculate('factor(0.5x^2-0.5)', {})).symbolic, '0.5 * (x - 1) * (x + 1)')
  assert.equal((await calculate('factor(0.3x^2-0.3)', {})).symbolic, '0.3 * (x - 1) * (x + 1)')
  assert.equal((await calculate('factor(1.5x^2-1.5)', {})).symbolic, '1.5 * (x - 1) * (x + 1)')
})

test('factor of a float polynomial in two names takes out its float leading coefficient', async () => {
  assert.equal((await calculate('factor(0.5x^2-0.5y^2)', {})).symbolic, '0.5 * (x + y) * (x - y)')
})

test('factor of a float root rounds its digits, as solve does', async () => {
  assert.equal(
    (await calculate('factor(x^2-0.2)', {})).symbolic,
    '(x - 0.44721359549996) * (x + 0.44721359549996)',
  )
})

test('expand of a float rounds its digits, as solve does', async () => {
  assert.equal((await calculate('expand(1/3*(x+0.5))', {})).symbolic, '1/3 * x + 0.16666666666667')
})

test('expand of a power of 50 still multiplies out', async () => {
  assert.ok(
    (await calculate('expand((x+1)^50)', {})).symbolic.startsWith('x^50 + 50x^49 + 1225x^48'),
  )
})

test('expand of a sum to a large power is refused quickly, with the usual hint', async () => {
  const error = await failure('expand((a+b+c+d)^30)')
  assert.equal(error.message, "Can't expand this")
  assert.match(error.hint ?? '', /expand\(\(x\+1\)\^3\)/)
})

test('expand of a large power is refused rather than run out of stack', async () => {
  assert.equal((await failure('expand((x+1)^1000)')).message, "Can't expand this")
})

test('factor of a large power is refused rather than run out of stack', async () => {
  assert.equal((await failure('factor(x^100000-1)')).message, "Can't factor this")
})

test('a single-quoted string is blanked as a double-quoted one is', () => {
  assert.equal(maskCode("f('a;b')"), 'f(     )')
  assert.equal(maskForSplitting("'a=b' + 1"), '      + 1')
})

test('a quote after a value is transpose and opens no string', () => {
  assert.equal(maskCode("A';2"), "A';2")
  assert.equal(maskCode("(A)'; 2"), "(A)'; 2")
  assert.equal(maskCode("A''; 2"), "A''; 2")
})

test('an unclosed single quote is code, so it hides nothing that follows it', () => {
  assert.equal(maskForSplitting("2 + 'a; 3"), "2 + 'a; 3")
})

test('a transpose after factorial, percent, a decimal point or a letter beyond ASCII is not a string', () => {
  for (const value of ["A!'", "20%'", "2.'", "α'", "Ä'"]) {
    assert.equal(maskCode(`${value};2`), `${value};2`, value)
    assert.equal(maskCode(`${value} # c`), `${value} ` + ' '.repeat(3), value)
  }
})

test('a line break at the top level ends the value before it, so a quote after it opens a string', () => {
  assert.equal(maskCode("1\n'a;b'"), '1\n     ')
  assert.equal(maskCode("1 # c\n'a;b'"), '1' + ' '.repeat(4) + '\n     ')
})

test('a line break inside brackets keeps the value before it, so a quote after it is transpose', () => {
  assert.equal(maskCode("(A\n'a;b')"), "(A\n'a;b')")
})
