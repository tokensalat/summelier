import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate, withAns } from '../src/engine.ts'
import { evaluate } from '../src/math.ts'

// one fixed seed, so every run generates the same numbers
const SEED = propertySeed(20261227)
const RUNS = propertyRuns(150)
const RELATIVE_TOLERANCE = 1e-12
const SAFE = Number.MAX_SAFE_INTEGER

const valueOf = (text: string): number | undefined => {
  try {
    const value: unknown = evaluate(text, {})
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
  } catch {
    return undefined
  }
}

const agrees = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(Math.abs(expected), Number.MIN_VALUE)

// a whole number a double holds exactly: its digits are the digits it has
const safeWhole = fc.integer({ min: -SAFE, max: SAFE })

// a whole sum of two safe numbers is their exact sum, digit for digit, in the symbolic result
test('a sum of two whole numbers up to 2^53 - 1 is their exact sum, digit for digit', async () => {
  await fc.assert(
    fc.asyncProperty(safeWhole, safeWhole, async (a, b) => {
      const { symbolic } = await calculate(`(${a}) + (${b})`, {})
      assert.equal(symbolic, (BigInt(a) + BigInt(b)).toString(), `(${a}) + (${b})`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// math.js compares numbers within a relative 1e-12, so whole numbers that differ by less than that compare equal;
// the generator keeps the two sides at most 10^9, where every distinct whole number differs by more than 1e-12 of itself
const smallWhole = fc.integer({ min: -(10 ** 9), max: 10 ** 9 })
test('two distinct whole numbers up to 10^9 are never equal', async () => {
  await fc.assert(
    fc.asyncProperty(smallWhole, smallWhole, async (a, b) => {
      fc.pre(a !== b)
      assert.equal((await calculate(`${a} = ${b}`, {})).symbolic, 'false', `${a} = ${b}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('two whole numbers past 2^53 with different digits are not equal', async () => {
  assert.equal(
    (await calculate('12345678901234567890 = 12345678901234567891', {})).symbolic,
    'false',
  )
})

test('a whole number past 2^53 keeps its digits in a sum', async () => {
  assert.equal((await calculate('9007199254740993 + 0', {})).symbolic, '9007199254740993')
})

test('a difference of two whole numbers past 2^53 is their exact difference', async () => {
  assert.equal(
    (await calculate('1000000000000000000001 - 1000000000000000000000', {})).symbolic,
    '1',
  )
})

test('a symbolic result and its numeric value agree past 2^53', async () => {
  const { symbolic, numeric } = await calculate('(2^60+1)-2^60', {})
  assert.ok(agrees(valueOf(numeric) ?? NaN, valueOf(symbolic) ?? NaN), `${symbolic} vs ${numeric}`)
  assert.equal(symbolic, '1')
  assert.equal(numeric, '1')
})

test('a sum with a decimal past 2^53 is exact, as a decimal', async () => {
  assert.equal((await calculate('9007199254740993 + 0.5', {})).symbolic, '9007199254740993.5')
})

test('a quotient past 2^53 that does not end is exact, as a fraction', async () => {
  assert.equal((await calculate('9007199254740993/7 + 0', {})).symbolic, '9007199254740993/7')
})

test('a sum with a decimal part far past 2^53 is exact in symbolic and in its TeX', async () => {
  const shown = await calculate('1e25+0.5', {})
  assert.equal(shown.symbolic, '10000000000000000000000000.5')
  assert.equal(shown.symbolicTex, '10\\,000\\,000\\,000\\,000\\,000\\,000\\,000\\,000.5')
})

test('a sum with a long decimal part is exact in symbolic and in its TeX', async () => {
  const shown = await calculate('1e20+0.123456789', {})
  assert.equal(shown.symbolic, '100000000000000000000.123456789')
  assert.equal(shown.symbolicTex, '100\\,000\\,000\\,000\\,000\\,000\\,000.123\\,456\\,789')
})

test('a whole sum past 2^53 shows its exact digits in its TeX', async () => {
  assert.equal(
    (await calculate('9007199254740993+0', {})).symbolicTex,
    '9\\,007\\,199\\,254\\,740\\,993',
  )
})

test('a numeric value that is already exact keeps its text', async () => {
  assert.equal((await calculate('2.5*1e20', {})).numeric, '250000000000000000000')
})

test('a non-integer quotient of a big value keeps master output', async () => {
  const shown = await calculate('6.674e-11*5.972e24/6371000^2', {})
  assert.equal(shown.symbolic, '9.81953203281595912612')
  assert.equal(shown.numeric, '9.819532032816')
})

test('a numeric value past 2^53 is its exact value, rounded as numbers are', async () => {
  assert.equal((await calculate('(2^60+1)-2^60+0.5', {})).numeric, '1.5')
})

test('a result that is already exact keeps its text, as 6.022e23 does', async () => {
  assert.equal((await calculate('6.022e23', {})).symbolic, '6.022e+23')
  assert.equal((await calculate('6.022e23', {})).numeric, '6.022e+23')
})

test('a difference that is exactly -10^30 shows all its digits, not the double -1e+30', async () => {
  assert.equal(
    (await calculate('-999999999999999999999999999991 - 9', {})).symbolic,
    '-1000000000000000000000000000000',
  )
})

// master rounds a value near 10^k to the double 10^k, which it writes as 1e+k; the exact value is 10^k, so its digits
// are shown, whichever side of the power the typed numbers fall
const powerOfTenPast2To53 = fc.integer({ min: 17, max: 30 })
const offsetFromPower = fc.integer({ min: 1, max: 9 })
test('a sum or difference that is exactly a power of ten past 2^53 shows all its digits', async () => {
  await fc.assert(
    fc.asyncProperty(powerOfTenPast2To53, offsetFromPower, async (exponent, offset) => {
      const power = 10n ** BigInt(exponent)
      const below = power - BigInt(offset)
      assert.equal((await calculate(`${below} + ${offset}`, {})).symbolic, power.toString())
      assert.equal((await calculate(`-${below} - ${offset}`, {})).symbolic, (-power).toString())
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('ans of a whole sum past 2^53 keeps the text master gives it', async () => {
  assert.equal((await calculate('9007199254740993 + 0', {})).ans, '9.007199254740992e+15 + 0')
})

test('a definition of a whole sum past 2^53 is exact in its result and keeps its stored text', async () => {
  const defined = await calculate('x = 9007199254740993 + 0', {})
  assert.equal(defined.symbolic, '9007199254740993')
  assert.equal(defined.define?.expr, '9.007199254740992e+15 + 0')
})

test('a power of two past 2^53 keeps its numeric approximation', async () => {
  assert.equal((await calculate('2^100', {})).numeric, '1.2676506002282e+30')
})

test('a power of ten past the digit cap keeps its symbolic form', async () => {
  assert.equal((await calculate('10^400', {})).symbolic, '1e+400')
  assert.equal((await calculate('10^400', {})).numeric, '1e+400')
})

test('a power past the digit cap has no exact value, so its numeric overflow stays', async () => {
  assert.equal((await calculate('2^100000', {})).numeric, 'Infinity')
})

test('a name in the input is not exact, so its result stays as before', async () => {
  assert.equal((await calculate('9007199254740993 * pi', {})).numeric, '2.8296951008114e+16')
})

test('a user function named fraction is not the built-in, so its result stays as before', async () => {
  const vars = { fraction: 'fraction(t) = 2 * t' }
  assert.equal(
    (await calculate('fraction(9007199254740993) + 0', vars)).symbolic,
    '18014398509481984',
  )
})

test('a user function named gcd is not the built-in, so its call keeps the user result', async () => {
  const vars = { gcd: 'gcd(t) = 2 * t' }
  assert.equal((await calculate('gcd(9007199254740993) + 0', vars)).symbolic, '18014398509481984')
})

test('a user function named gcd leaves mod exact, since only its own name is shadowed', async () => {
  const vars = { gcd: 'gcd(a, b) = a + b' }
  assert.equal((await calculate('9007199254740993 mod 2', vars)).symbolic, '1')
  assert.equal((await calculate('mod(9007199254740993, 2) + 0', vars)).numeric, '1')
})

test('ans of a whole number past 2^53 with a safe integer value keeps its digits', async () => {
  assert.equal((await calculate('9007199254740993 mod 2', {})).ans, '1')
  assert.equal((await calculate('gcd(9007199254740993, 3)', {})).ans, '3')
})

test('a definition with a safe integer value stores its digits', async () => {
  assert.equal((await calculate('x = 9007199254740993 mod 2', {})).define?.expr, '1')
})

test('ans of a mod past 2^53 keeps its digits, whatever their size', async () => {
  assert.equal((await calculate('(-7) mod 10^20', {})).ans, '99999999999999999993')
})

test('a definition of a mod past 2^53 stores its digits, whatever their size', async () => {
  assert.equal((await calculate('x = (-7) mod 10^20', {})).define?.expr, '99999999999999999993')
})

test('ans of an lcm past 2^53 keeps its exact digits', async () => {
  assert.equal((await calculate('lcm(9007199254740993, 2)', {})).ans, '18014398509481986')
})

// ans is read as a double when it is named, so its digits past 2^53 read back rounded; only the stored text is exact
test('ans of a quotient whose numerator or denominator is past double range reads back as a number', async () => {
  const shown = await calculate('combinations(500, 100)*0.21^100*0.79^400', {})
  assert.ok(shown.ans !== undefined)
  assert.ok(Number.isFinite(Number(shown.ans)), shown.ans)
  assert.equal((await calculate('ans + 0', withAns({}, shown.ans))).numeric, shown.numeric)
})

const wholeDividend = fc.bigInt({ min: 2n ** 53n, max: 10n ** 30n })
const wideDivisor = fc.bigInt({ min: 2n, max: 10n ** 20n })
test('ans of a whole number past 2^53 mod a divisor up to 10^20 reads back as the remainder', async () => {
  await fc.assert(
    fc.asyncProperty(wholeDividend, wideDivisor, async (a, d) => {
      const { ans } = await calculate(`${a} mod ${d}`, {})
      assert.equal(ans, (a % d).toString(), `${a} mod ${d}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a quotient past 2^53 that does not end shows as a fraction, where it showed an approximation', async () => {
  assert.equal((await calculate('10^20/3', {})).symbolic, '100000000000000000000/3')
})

test('ans of a fraction past 2^53 with a safe numerator and denominator is that fraction', async () => {
  assert.equal((await calculate('gcd(9007199254740993, 3)/7', {})).ans, '3/7')
  assert.equal((await calculate('1/gcd(9007199254740993, 3)', {})).ans, '1/3')
})

test('a definition of a fraction past 2^53 with a safe numerator stores that fraction', async () => {
  assert.equal((await calculate('x = gcd(9007199254740993, 3)/7', {})).define?.expr, '3/7')
})

test('ans of a gcd over a denominator reads back as the same value', async () => {
  await fc.assert(
    fc.asyncProperty(
      sharedGcdFactor,
      gcdCofactor,
      gcdCofactor,
      smallDenominator,
      async (g, x, y, d) => {
        const { ans } = await calculate(`gcd(${g * x}, ${g * y})/${d}`, {})
        assert.ok(ans !== undefined)
        const readBack = await calculate(ans, {})
        assert.equal(
          readBack.numeric,
          (await calculate(`${gcdOf(g * x, g * y)}/${d}`, {})).numeric,
          ans,
        )
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

const wholeMod = fc.bigInt({ min: 2n ** 53n, max: 10n ** 30n })
const divisorUpToBillion = fc.bigInt({ min: 1n, max: 10n ** 9n })
test('ans of a whole number past 2^53 mod a small divisor reads back as the remainder', async () => {
  await fc.assert(
    fc.asyncProperty(wholeMod, divisorUpToBillion, async (a, d) => {
      assert.equal((await calculate(`${a} mod ${d}`, {})).ans, (a % d).toString(), `${a} mod ${d}`)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a gcd past 2^53 over 7 is 3/7, as the typed 3/7 is', async () => {
  const typed = await calculate('3/7', {})
  const shown = await calculate('gcd(9007199254740993, 3)/7', {})
  assert.equal(shown.symbolic, typed.symbolic)
  assert.equal(shown.symbolicTex, typed.symbolicTex)
  assert.equal(shown.numeric, typed.numeric)
})

test('one over a gcd past 2^53 is 1/3, as the typed 1/3 is', async () => {
  const typed = await calculate('1/3', {})
  const shown = await calculate('1/gcd(9007199254740993, 3)', {})
  assert.equal(shown.symbolic, typed.symbolic)
  assert.equal(shown.numeric, typed.numeric)
})

const gcdOf = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcdOf(b, a % b))
const sharedGcdFactor = fc.bigInt({ min: 1n, max: 10n ** 12n })
const gcdCofactor = fc.bigInt({ min: 2n ** 53n, max: 2n ** 60n })
const smallDenominator = fc.integer({ min: 2, max: 1000 })
test('a gcd past 2^53 over a denominator reads as the same value typed over that denominator', async () => {
  await fc.assert(
    fc.asyncProperty(
      sharedGcdFactor,
      gcdCofactor,
      gcdCofactor,
      smallDenominator,
      async (g, x, y, d) => {
        const gcd = gcdOf(g * x, g * y)
        const shown = await calculate(`gcd(${g * x}, ${g * y})/${d}`, {})
        const typed = await calculate(`${gcd}/${d}`, {})
        // the symbolic may be written in another form, such as 0.5 for 1/2, so it is compared as a value
        assert.equal(
          (await calculate(`${shown.symbolic} = ${gcd}/${d}`, {})).symbolic,
          'true',
          `gcd/${d}`,
        )
        assert.equal(shown.numeric, typed.numeric, `gcd/${d}`)
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a whole sum past 2^53 with a unit keeps its unit', async () => {
  assert.equal((await calculate('100000000000000000001 @m', {})).symbolic, '100 Em')
})

// a decimal is m * 10^e with m up to 9999; the exponent runs from 10^-60 to 10^60, far past the 10^-12
// where math.js equal's relative tolerance would hide a difference
const decimal = fc.record({
  mantissa: fc.integer({ min: 1, max: 9999 }),
  exponent: fc.integer({ min: -60, max: 60 }),
})
const textOf = ({ mantissa, exponent }: { mantissa: number; exponent: number }) =>
  `${mantissa}e${exponent}`
// the exact rational value as a pair of integers, so equal decimals compare equal exactly
const exactOf = ({ mantissa, exponent }: { mantissa: number; exponent: number }) =>
  exponent >= 0
    ? [BigInt(mantissa) * 10n ** BigInt(exponent), 1n]
    : [BigInt(mantissa), 10n ** BigInt(-exponent)]
const sameValue = (
  a: { mantissa: number; exponent: number },
  b: { mantissa: number; exponent: number },
) => {
  const [an, ad] = exactOf(a)
  const [bn, bd] = exactOf(b)
  return an * bd === bn * ad
}

test('two decimals are equal exactly when they have the same value', async () => {
  await fc.assert(
    fc.asyncProperty(decimal, decimal, async (a, b) => {
      const expected = sameValue(a, b) ? 'true' : 'false'
      assert.equal(
        (await calculate(`${textOf(a)} = ${textOf(b)}`, {})).symbolic,
        expected,
        `${textOf(a)} = ${textOf(b)}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('two decimals far below 10^-12 that differ are not equal', async () => {
  assert.equal((await calculate('1e-20 = 2e-20', {})).symbolic, 'false')
})

test('two whole numbers 10^15 apart by one are not equal', async () => {
  assert.equal((await calculate('1000000000000000 = 1000000000000001', {})).symbolic, 'false')
})

test('a sum of two decimals has the value of the exact sum, symbolic and numeric', async () => {
  await fc.assert(
    fc.asyncProperty(decimal, decimal, async (a, b) => {
      const expected = Number(textOf(a)) + Number(textOf(b))
      const { symbolic, numeric } = await calculate(`${textOf(a)} + ${textOf(b)}`, {})
      const shown = valueOf(symbolic)
      assert.ok(
        shown !== undefined && agrees(shown, expected),
        `${textOf(a)} + ${textOf(b)} -> ${symbolic}`,
      )
      const approx = valueOf(numeric)
      assert.ok(
        approx !== undefined && agrees(approx, expected),
        `${textOf(a)} + ${textOf(b)} -> ${numeric}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// adding a step to a number past 2^53 always changes its digits, so the two sides are never equal
const bigInteger = fc.bigInt({ min: 2n ** 53n, max: 10n ** 30n })
const bigStep = fc.bigInt({ min: 1n, max: 10n ** 15n })
test('a whole number past 2^53 is never equal to itself plus a step', async () => {
  await fc.assert(
    fc.asyncProperty(bigInteger, bigStep, async (a, step) => {
      assert.equal(
        (await calculate(`${a} = ${a + step}`, {})).symbolic,
        'false',
        `${a} = ${a + step}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a tiny decimal is m * 10^e with e from -60 to -13, far below the relative tolerance of math.js equal
const tinyDecimal = fc.record({
  mantissa: fc.integer({ min: 1, max: 9000 }),
  step: fc.integer({ min: 1, max: 999 }),
  exponent: fc.integer({ min: -60, max: -13 }),
})
test('a tiny decimal is never equal to itself plus a step', async () => {
  await fc.assert(
    fc.asyncProperty(tinyDecimal, async ({ mantissa, step, exponent }) => {
      const text = `${mantissa}e${exponent} = ${mantissa + step}e${exponent}`
      assert.equal((await calculate(text, {})).symbolic, 'false', text)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a fraction with a nonzero denominator, written in brackets so each part reads as typed
const rational = fc.record({
  numerator: fc.integer({ min: -(10 ** 6), max: 10 ** 6 }),
  denominator: fc.integer({ min: 1, max: 10 ** 6 }),
})
test('two fractions added equal their cross-multiplied sum, however the sides are written', async () => {
  await fc.assert(
    fc.asyncProperty(rational, rational, async (p, q) => {
      const sum = `(${p.numerator})/(${p.denominator}) + (${q.numerator})/(${q.denominator})`
      const crossed = `((${p.numerator})*(${q.denominator}) + (${q.numerator})*(${p.denominator}))/((${p.denominator})*(${q.denominator}))`
      assert.equal(
        (await calculate(`${sum} = ${crossed}`, {})).symbolic,
        'true',
        `${sum} = ${crossed}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a decimal divided by three and times three is the decimal, exactly', async () => {
  await fc.assert(
    fc.asyncProperty(decimal, async (a) => {
      const text = `${textOf(a)}/3*3 = ${textOf(a)}`
      assert.equal((await calculate(text, {})).symbolic, 'true', text)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('two decimals multiply the same either way round', async () => {
  await fc.assert(
    fc.asyncProperty(decimal, decimal, async (a, b) => {
      const text = `(${textOf(a)})*(${textOf(b)}) = (${textOf(b)})*(${textOf(a)})`
      assert.equal((await calculate(text, {})).symbolic, 'true', text)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a whole number past 2^53 in either sign, and one within the safe range, to mix with it
const bigWhole = fc.oneof(
  bigInteger,
  bigInteger.map((value) => -value),
)
const wholeNumber = fc.oneof(bigWhole, fc.bigInt({ min: -(2n ** 53n) + 1n, max: 2n ** 53n - 1n }))

// a whole sum or difference with a literal past 2^53 is exact, whichever side the big one is on
test('a sum of whole numbers with one past 2^53 is their exact sum', async () => {
  await fc.assert(
    fc.asyncProperty(wholeNumber, bigWhole, async (a, b) => {
      const text = `(${a}) + (${b})`
      assert.equal((await calculate(text, {})).symbolic, (a + b).toString(), text)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a difference of whole numbers with one past 2^53 is their exact difference', async () => {
  await fc.assert(
    fc.asyncProperty(bigWhole, wholeNumber, async (a, b) => {
      const text = `(${a}) - (${b})`
      assert.equal((await calculate(text, {})).symbolic, (a - b).toString(), text)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

// a definition shows the exact value of its sum in its result, so the value is not rounded on the way
test('a definition of a whole sum past 2^53 shows its exact value in its result', async () => {
  await fc.assert(
    fc.asyncProperty(bigWhole, bigWhole, async (a, b) => {
      const sum = `(${a}) + (${b})`
      assert.equal((await calculate(`x = ${sum}`, {})).symbolic, (a + b).toString(), sum)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
