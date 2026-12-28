import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate } from '../src/engine.ts'
import { typedText } from '../src/percent.ts'

test('X% of Y is read as X/100 times Y', () => {
  assert.equal(typedText('20% of 80', {}).text, '20/100 * 80')
  assert.equal(typedText('20 % of 80', {}).text, '20/100 * 80')
})

test('X% off Y is read as Y times 1 minus X/100', () => {
  assert.equal(typedText('15% off 50', {}).text, '(1 - 15/100) * 50')
})

test('each percent word takes the operand after it, in a chain', () => {
  assert.equal(typedText('10% off 20% off 100', {}).text, '(1 - 10/100) * (1 - 20/100) * 100')
})

test('a plain modulo is left as it is', () => {
  assert.equal(typedText('7 % 3', {}).text, '7 % 3')
  assert.equal(typedText('20 mod of', {}).text, '20 mod of')
})

test('a percent after an exponent binds to its number, so 2^10% is 2^(10/100)', () => {
  assert.equal(typedText('2^10%', {}).text, '2^(10/100)')
  assert.equal(typedText('2^-10%', {}).text, '2^-(10/100)')
  assert.equal(typedText('2^10.%', {}).text, '2^(10.0/100)')
})

test('a percent after an exponent binds to a name, bracket, call or factorial', () => {
  assert.equal(typedText('2^x%', {}).text, '2^(x/100)')
  assert.equal(typedText('2^(10)%', {}).text, '2^((10)/100)')
  assert.equal(typedText('2^f(3)%', {}).text, '2^(f(3)/100)')
  assert.equal(typedText('2^5!%', {}).text, '2^(5!/100)')
})

test('a space before the percent after a point operand is kept out of the number', () => {
  assert.equal(typedText('2^10. %', {}).text, '2^(10.0/100)')
  assert.equal(typedText('2^-10. %', {}).text, '2^-(10.0/100)')
  assert.equal(typedText('x^2. %', {}).text, 'x^(2.0/100)')
})

test('nested percents keep the edits of each bracket apart', () => {
  assert.equal(typedText('2^(2^10%)%', {}).text, '2^((2^(10/100))/100)')
  assert.equal(typedText('2^(20% of 50)%', {}).text, '2^((20/100 * 50)/100)')
})

test('a percent after a product written in an exponent is left as the product', () => {
  assert.equal(typedText('2^x(3)%', { x: '2' }).text, '2^x*(3)%')
})

test('a percent after a name and a space before its call bracket binds to the call', () => {
  assert.equal(typedText('2^f (3)%', {}).text, '2^(f (3)/100)')
  assert.equal(typedText('2^5 !%', {}).text, '2^(5 !/100)')
})

test('a percent after an exponent is a modulo when an operand follows it', () => {
  assert.equal(typedText('2^10 % 3', {}).text, '2^10 % 3')
  assert.equal(typedText('2^10 % -3', {}).text, '2^10 % -3')
  assert.equal(typedText('2^10%+1', {}).text, '2^10%+1')
  assert.equal(typedText('2^x % 3', {}).text, '2^x % 3')
  assert.equal(typedText('2^(10) % 3', {}).text, '2^(10) % 3')
  assert.equal(typedText('2^f(3) % 2', {}).text, '2^f(3) % 2')
})

test('a percent word with no operand after it is refused with a hint', () => {
  assert.throws(() => typedText('20% of', {}), {
    message: 'A percent needs a number after of',
    hint: 'Write the amount after of, e.g. 20% of 80.',
    pos: 2,
  })
  assert.throws(() => typedText('20 % off  ', {}), { message: /number after off/, pos: 3 })
  assert.throws(() => typedText('20% of * 3', {}), { message: /number after of/ })
})

test('a percent word is a modulo when a variable of that name is defined', () => {
  assert.equal(typedText('7 % of', { of: '5' }).text, '7 % of')
  assert.equal(typedText('7 % off', { off: '2' }).text, '7 % off')
})

test('a percent word followed by an operand is a percent even when the name is defined', () => {
  assert.equal(typedText('20% of 80', { of: '5' }).text, '20/100 * 80')
})

test('an operand may start with a sign, a bracket, a unit or a point', () => {
  assert.equal(typedText('20% of -80', {}).text, '20/100 * -80')
  assert.equal(typedText('20% of (2+2)', {}).text, '20/100 * (2+2)')
  assert.equal(typedText('20% of 80 @m', {}).text, '20/100 * 80 @m')
  assert.equal(typedText('20% of .5', {}).text, '20/100 * .5')
})

test('a percent not written with a number, such as (x)% off, is left for math.js', () => {
  assert.equal(typedText('(x)% off 50', {}).text, '(x)% off 50')
})

test('a position in the read text maps back to the typed input', () => {
  const typed = typedText('20% of 80 +', {})
  assert.equal(typed.text, '20/100 * 80 +')
  assert.equal(typed.inputPos(typed.text.indexOf('+')), '20% of 80 +'.indexOf('+'))
  assert.equal(typed.inputPos(0), 0)
  assert.equal(typed.inputPos(typed.text.indexOf('80')), '20% of 80 +'.indexOf('80'))
})

test('an exponent is part of the number a percent word takes', () => {
  assert.equal(typedText('1e-2% off 80', {}).text, '(1 - 1e-2/100) * 80')
  assert.equal(typedText('2.5E+1% of 80', {}).text, '2.5E+1/100 * 80')
})

test('a leading minus belongs to the discount literal of an off percent', () => {
  assert.equal(typedText('-20% off 100', {}).text, '(1 - (-20)/100) * 100')
})

test('a leading plus belongs to the discount literal of an off percent', () => {
  assert.equal(typedText('+20% off 100', {}).text, '(1 - (+20)/100) * 100')
})

test('a sign after an operator or separator belongs to the discount literal', () => {
  assert.equal(typedText('2 * -20% off 100', {}).text, '2 * (1 - (-20)/100) * 100')
  assert.equal(typedText('f(-20% off 100)', {}).text, 'f((1 - (-20)/100) * 100)')
  assert.equal(typedText('y = - 20% off 100', {}).text, 'y = (1 - (-20)/100) * 100')
  assert.equal(typedText('1 + -20% off 100', {}).text, '1 + (1 - (-20)/100) * 100')
})

test('a minus after a number or name stays binary', () => {
  assert.equal(typedText('200 - 20% off 100', {}).text, '200 - (1 - 20/100) * 100')
  assert.equal(typedText('x-20% off 100', {}).text, 'x-(1 - 20/100) * 100')
})

test('a sign on a percent of is left as a separate sign', () => {
  assert.equal(typedText('-20% of 100', {}).text, '-20/100 * 100')
})

test('a percent word after a hash comment is not read', () => {
  assert.equal(typedText('2+2 # 20% of', {}).text, '2+2 # 20% of')
  assert.equal(typedText('2+2 # 20% off 100', {}).text, '2+2 # 20% off 100')
})

test('a hash inside a string does not start a comment', () => {
  assert.equal(typedText('"#" 20% of 80', {}).text, '"#" 20/100 * 80')
})

test('a percent word inside a string is not read', () => {
  assert.equal(typedText('"20% of" + 1', {}).text, '"20% of" + 1')
})

test('a sign after of is unary, so it belongs to the discount literal', () => {
  assert.equal(typedText('20% of -10% off 100', {}).text, '20/100 * (1 - (-10)/100) * 100')
  assert.equal(typedText('20% of +10% off 100', {}).text, '20/100 * (1 - (+10)/100) * 100')
})

test('a sign after off is unary, so it belongs to the discount literal', () => {
  assert.equal(typedText('50% off -10% off 100', {}).text, '(1 - 50/100) * (1 - (-10)/100) * 100')
})

test('a string after a percent of is an operand, so the string is kept', () => {
  assert.equal(typedText('20% of "abc" + 80', {}).text, '20/100 * "abc" + 80')
})

test('a string operand makes the calculation an error, not a number', async () => {
  await assert.rejects(async () => await calculate('20% of "abc" + 80', {}))
})

test('a string before a unary sign is an operand, so the sign stays binary', () => {
  assert.equal(typedText('"abc" -20% off 100', {}).text, '"abc" -(1 - 20/100) * 100')
})

test('a comment is never covered by a percent edit, even across a newline', () => {
  assert.throws(() => typedText('20% of # c\n80', {}), { message: /number after of/ })
})

test('of stays a modulo when it is defined and a sign follows it', () => {
  assert.equal(typedText('7 % of - 1', { of: '5' }).text, '7 % of - 1')
  assert.equal(typedText('7 % of + 1', { of: '5' }).text, '7 % of + 1')
})

test('of stays a modulo when it is defined and a bracket follows it', () => {
  assert.equal(typedText('7 % of(3)', { of: 'x + 1' }).text, '7 % of(3)')
})

test('off stays a modulo when it is defined and a sign follows the number before it', () => {
  assert.equal(typedText('20 % off - 3', { off: '6' }).text, '20 % off - 3')
})

test('a defined of followed by a bracket in a function definition stays a modulo', () => {
  assert.equal(typedText('f(of)= 7 % of - of', { of: '' }).text, 'f(of)= 7 % of - of')
})

test('a percent of followed by a list is read when of is defined', () => {
  assert.equal(typedText('20% of [1,2]', { of: '5' }).text, '20/100 * [1,2]')
})

test('a sign after a bracket is unary, so it belongs to the discount literal', () => {
  assert.equal(typedText('[-20% off 100, 5]', {}).text, '[(1 - (-20)/100) * 100, 5]')
})

test('a sign after a separator, brace, comparison, colon, caret or mod is unary', () => {
  assert.equal(typedText('1;-20% off 100', {}).text, '1;(1 - (-20)/100) * 100')
  assert.equal(typedText('{-20% off 100}', {}).text, '{(1 - (-20)/100) * 100}')
  assert.equal(typedText('1<-20% off 100', {}).text, '1<(1 - (-20)/100) * 100')
  assert.equal(typedText('1>-20% off 100', {}).text, '1>(1 - (-20)/100) * 100')
  assert.equal(typedText('a:-20% off 100', {}).text, 'a:(1 - (-20)/100) * 100')
  assert.equal(typedText('2^-20% off 100', {}).text, '2^(1 - (-20)/100) * 100')
  assert.equal(typedText('7 mod -20% off 100', {}).text, '7 mod (1 - (-20)/100) * 100')
})

test('a sign after a percent sign stays binary', () => {
  assert.equal(typedText('7 % -20% off 100', {}).text, '7 % -(1 - 20/100) * 100')
})

test('a bracket is a valid operand of a percent of', () => {
  assert.equal(typedText('20% of [1,2]', {}).text, '20/100 * [1,2]')
})

test('a bracket is a valid operand of a percent off', () => {
  assert.equal(typedText('15% off [100, 50]', {}).text, '(1 - 15/100) * [100, 50]')
})

test('many unclosed exponent brackets are read in linear time', () => {
  const input = '2^('.repeat(20000)
  const started = performance.now()
  assert.equal(typedText(input, {}).text, input)
  assert.ok(performance.now() - started < 500)
})

test('a long run of spaces before a percent word is read in linear time', () => {
  const input = `1+${' '.repeat(50000)}2`
  const started = performance.now()
  assert.equal(typedText(input, {}).text, input)
  assert.ok(performance.now() - started < 500)
})
