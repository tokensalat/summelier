import assert from 'node:assert/strict'
import { test } from 'node:test'
import { radianCallMarks, radianCallsText, radianText, translate } from '../src/degrees.ts'

const none: ReadonlySet<string> = new Set()

test('a trigonometric call is read as its degree version', () => {
  assert.equal(translate('sin(30)', 'deg', none).text, 'sin_deg(30)')
  assert.equal(translate('cos(x) + tan(x)', 'deg', none).text, 'cos_deg(x) + tan_deg(x)')
  assert.equal(
    translate('sec(x) csc(x) cot(x)', 'deg', none).text,
    'sec_deg(x) csc_deg(x) cot_deg(x)',
  )
  assert.equal(translate('sin (30)', 'deg', none).text, 'sin_deg (30)')
})

test('an inverse trigonometric call is read as its degree version, arc names too', () => {
  assert.equal(translate('asin(0.5)', 'deg', none).text, 'asin_deg(0.5)')
  assert.equal(translate('arcsin(0.5)', 'deg', none).text, 'asin_deg(0.5)')
  assert.equal(translate('acos(x) arccos(x)', 'deg', none).text, 'acos_deg(x) acos_deg(x)')
  assert.equal(translate('atan(x) arctan(x)', 'deg', none).text, 'atan_deg(x) atan_deg(x)')
  assert.equal(
    translate('acot(x) asec(x) acsc(x)', 'deg', none).text,
    'acot_deg(x) asec_deg(x) acsc_deg(x)',
  )
  assert.equal(translate('atan2(y, x)', 'deg', none).text, 'atan2_deg(y, x)')
})

test('a trigonometric name is left alone in radian mode', () => {
  assert.equal(translate('sin(30)', 'rad', none).text, 'sin(30)')
})

test('a radian name written with _rad is read as the radian function in both modes', () => {
  assert.equal(translate('sin_rad(37)', 'rad', none).text, 'sin(37)')
  assert.equal(translate('atan_rad(3)/2', 'deg', none).text, 'atan(3)/2')
  assert.equal(translate('arcsin_rad(0.5)', 'deg', none).text, 'asin(0.5)')
})

test('a degree name written with _deg is read as itself', () => {
  assert.equal(translate('sin_deg(30)', 'deg', none).text, 'sin_deg(30)')
  assert.equal(translate('sin_deg(30)', 'rad', none).text, 'sin_deg(30)')
})

test('a name that is not called is not renamed, so a unit such as sec keeps its meaning', () => {
  assert.equal(translate('90 sec to min', 'deg', none).text, '90 sec to min')
  assert.equal(translate('2 sec + sin(x)', 'deg', none).text, '2 sec + sin_deg(x)')
  assert.equal(translate('sin', 'deg', none).text, 'sin')
  assert.equal(translate('sec(x)', 'deg', none).text, 'sec_deg(x)')
})

test('a trig name passed to a function as a callback is renamed', () => {
  assert.equal(translate('map([30], sin)', 'deg', none).text, 'map([30], sin_deg)')
})

test('a name the user owns is not renamed', () => {
  const owned: ReadonlySet<string> = new Set(['tan', 'arcsin'])
  assert.equal(translate('tan(x)', 'deg', owned).text, 'tan(x)')
  assert.equal(
    translate('arcsin(0.5) + asin(0.5)', 'deg', owned).text,
    'arcsin(0.5) + asin_deg(0.5)',
  )
})

test('a 2 before a name is still a trigonometric name, and longer names are left alone', () => {
  assert.equal(translate('2sin(x)', 'deg', none).text, '2sin_deg(x)')
  assert.equal(
    translate('asinh(x)+sinh(x)+xsin(x)+sin2(x)', 'deg', none).text,
    'asinh(x)+sinh(x)+xsin(x)+sin2(x)',
  )
})

test('strings and comments keep their trigonometric names', () => {
  assert.equal(translate('"sin" + sin(x)', 'deg', none).text, '"sin" + sin_deg(x)')
  assert.equal(translate('sin(x) # sin(x)', 'deg', none).text, 'sin_deg(x) # sin(x)')
})

test('a position in the translated text maps back to the typed text', () => {
  const { inputPos } = translate('sin(x)+', 'deg', none)
  // the translated text is sin_deg(x)+: its + is at 9, which the typed text has at 6
  assert.equal(inputPos(10), 6)
  assert.equal(inputPos(7), 3)
  assert.equal(inputPos(0), 0)
})

test('a text with no trigonometric name is unchanged, with positions unchanged', () => {
  const { text, inputPos } = translate('2 + x', 'deg', none)
  assert.equal(text, '2 + x')
  assert.equal(inputPos(4), 4)
})

test('a degree name is read back as its radian name in a message or a hint', () => {
  assert.equal(
    radianText('Too many arguments in function sin_deg (expected: 1, actual: 2)'),
    'Too many arguments in function sin (expected: 1, actual: 2)',
  )
  assert.equal(radianText('Did you mean asin_deg(1/2)?'), 'Did you mean asin(1/2)?')
  assert.equal(radianText('Undefined symbol sin_degx'), 'Undefined symbol sin_degx')
})

test('a radian call is written with _rad so that it reads as radians in degree mode', () => {
  assert.equal(radianCallsText('sin(37/180 * pi)', none), 'sin_rad(37/180 * pi)')
  assert.equal(radianCallsText('atan(3) / 2', none), 'atan_rad(3) / 2')
  assert.equal(
    radianCallsText('1/180 * pi * cos(1/180 * pi * x)', none),
    '1/180 * pi * cos_rad(1/180 * pi * x)',
  )
  assert.equal(radianCallsText('sin_deg(x) + 2 sec(x)', none), 'sin_deg(x) + 2 sec_rad(x)')
  assert.equal(radianCallsText('x*2', none), 'x*2')
})

test('a radian callback is written with _rad so that it reads as radian in degree mode', () => {
  assert.equal(radianCallsText('map([y, 60], sin)', none), 'map([y, 60], sin_rad)')
})

test('a callback whose name the user owns is left alone when pasted in degree mode', () => {
  assert.equal(radianCallsText('map([y, 60], sin)', new Set(['sin'])), 'map([y, 60], sin)')
})

test('a radian call whose name the user owns is left alone when pasted in degree mode', () => {
  const owned: ReadonlySet<string> = new Set(['arcsin'])
  assert.equal(radianCallsText('arcsin(0.5) + sin(1)', owned), 'arcsin(0.5) + sin_rad(1)')
  assert.equal(radianCallsText('arcsin(0.5)', new Set()), 'arcsin_rad(0.5)')
})

test('a radian call is marked even when the user owns a function named with its _rad', () => {
  const owned: ReadonlySet<string> = new Set(['sin_rad'])
  assert.deepEqual(radianCallMarks('sin(2) + sin_rad(3)', owned), [true, false])
})

test('a radian callback is marked like a radian call, since its tex has a trigonometric head', () => {
  assert.deepEqual(radianCallMarks('map([y, 60], sin) + sin(y)', none), [true, true])
})

test('a callback the user owns is not marked', () => {
  assert.deepEqual(radianCallMarks('map([y, 60], sin)', new Set(['sin'])), [])
})

test('a parameter named as a trigonometric function is left alone when pasted in degree mode', () => {
  const owned: ReadonlySet<string> = new Set(['a', 'sin'])
  assert.equal(radianCallsText('f(a, sin) = max(a, sin)', owned), 'f(a, sin) = max(a, sin)')
})

test('a call the user owns is not marked as radian', () => {
  assert.deepEqual(radianCallMarks('sin(2) + cos_rad(3)', new Set(['sin'])), [false, true])
})
