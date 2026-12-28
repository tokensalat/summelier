import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ref } from 'vue'
import { calculate, type Entry } from '../src/engine.ts'
import {
  ansLead,
  inputInsert,
  pasteResultAt,
  recallForm,
  resultInsert,
  handleOf,
  matching,
  nameAtHandle,
  onFirstLine,
  joinPaste,
  onLastLine,
  pasteAt,
  pasteText,
  recent,
  useRecall,
  exactResultPiece,
  showsNumeric,
} from '../src/recall.ts'

const r = (...inputs: string[]) => inputs.map((input) => ({ input, kind: 'expr' }))

test('recent lists each input once, newest first', () => {
  assert.deepEqual(recent(r('a', 'b', 'a', 'c')), r('c', 'a', 'b'))
  const kinds = recent([
    { input: 'a', kind: 'error' },
    { input: 'a', kind: 'expr' },
  ])
  assert.deepEqual(kinds, [{ input: 'a', kind: 'expr' }]) // the latest use decides the kind
})

test('matching is a case-insensitive substring search', () => {
  assert.deepEqual(matching(r('x = 1', 'SIN(x)', 'y'), 'x'), r('x = 1', 'SIN(x)'))
  assert.deepEqual(matching(r('sin(x)'), 'SIN'), r('sin(x)'))
  assert.deepEqual(matching(r('SIN(x)'), 'sin'), r('SIN(x)'))
})

test('up/down browse the past and bring back the draft', () => {
  const text = ref('draft')
  const { step } = useRecall(() => r('1+1', '2+2', '3+3'), text)
  assert.equal(step(-1), false) // nothing newer than the draft
  assert.ok(step(1))
  assert.equal(text.value, '3+3')
  step(1)
  step(1)
  assert.equal(text.value, '1+1')
  assert.equal(step(1), false) // oldest reached
  step(-1)
  step(-1)
  step(-1)
  assert.equal(text.value, 'draft')
})

test('browsing with no history changes nothing', () => {
  const text = ref('abc')
  assert.equal(useRecall(() => [], text).step(1), false)
  assert.equal(text.value, 'abc')
})

test('reset makes the next browse start from the newest again', () => {
  const text = ref('')
  const { step, reset } = useRecall(() => r('a', 'b'), text)
  step(1)
  step(1)
  assert.equal(text.value, 'a')
  reset()
  step(1)
  assert.equal(text.value, 'b')
})

test('search finds matches, steps to older ones and accepts', () => {
  const text = ref('')
  const rc = useRecall(() => r('x = 1', 'y = 2', 'x = 3'), text)
  rc.openSearch()
  rc.search.value!.query = 'x'
  assert.equal(rc.hit.value?.input, 'x = 3')
  rc.moveSearch(1)
  assert.equal(rc.hit.value?.input, 'x = 1')
  rc.moveSearch(1) // clamped at the oldest match
  assert.equal(rc.hit.value?.input, 'x = 1')
  rc.moveSearch(-1)
  assert.equal(rc.hit.value?.input, 'x = 3')
  rc.moveSearch(-1) // clamped at the newest match
  assert.equal(rc.search.value!.skip, 0)
  assert.equal(rc.hit.value?.input, 'x = 3')
  rc.acceptSearch()
  assert.equal(text.value, 'x = 3')
  assert.equal(rc.search.value, null)

  rc.openSearch()
  rc.search.value!.query = 'y'
  rc.acceptSearch(0) // pick by index, as a click does
  assert.equal(text.value, 'y = 2')
})

test('opening the search again keeps the query being typed', () => {
  const rc = useRecall(() => r('x = 1', 'y = 2'), ref(''))
  rc.openSearch()
  rc.search.value!.query = 'x'
  rc.openSearch()
  assert.equal(rc.search.value!.query, 'x')
})

test('search with no match leaves the text alone on accept', () => {
  const text = ref('keep')
  const rc = useRecall(() => r('a'), text)
  rc.openSearch()
  rc.search.value!.query = 'zzz'
  assert.equal(rc.hit.value, undefined)
  rc.acceptSearch()
  assert.equal(text.value, 'keep')
  rc.moveSearch(1) // closed: ignored
  assert.equal(rc.search.value, null)
})

test('Up/Down only browse from the first/last line of a multi-line input', () => {
  const t = 'ab\ncd\nef'
  assert.ok(onFirstLine(t, 0) && onFirstLine(t, 2)) // before the first newline
  assert.ok(!onFirstLine(t, 3) && !onFirstLine(t, 9))
  assert.ok(onLastLine(t, 9) && onLastLine(t, 6))
  assert.ok(!onLastLine(t, 5) && !onLastLine(t, 0))
  assert.ok(onFirstLine('', 0) && onLastLine('', 0)) // single line: both
})

test('handleOf numbers variables 1 to 9, then 0, then a to z, in order', () => {
  assert.equal(handleOf(0), '1')
  assert.equal(handleOf(8), '9')
  assert.equal(handleOf(9), '0')
  assert.equal(handleOf(10), 'a')
  assert.equal(handleOf(35), 'z')
})

test('handleOf gives no handle past the 36th variable', () => {
  assert.equal(handleOf(36), undefined)
  assert.equal(handleOf(-1), undefined)
})

test('nameAtHandle finds the variable that holds a handle', () => {
  assert.equal(nameAtHandle(['x', 'y', 'z'], '2'), 'y')
  assert.equal(nameAtHandle(['x', 'y', 'z'], '1'), 'x')
})

test('nameAtHandle reaches past the ninth variable with 0 and then letters', () => {
  const names = Array.from({ length: 12 }, (_, i) => `v${i}`)
  assert.equal(nameAtHandle(names, '0'), 'v9')
  assert.equal(nameAtHandle(names, 'a'), 'v10')
})

test('nameAtHandle is undefined for a handle with no variable', () => {
  assert.equal(nameAtHandle(['x'], '2'), undefined)
  assert.equal(nameAtHandle(['x'], 'A'), undefined)
  assert.equal(nameAtHandle(['x'], '12'), undefined)
})

test('pasteText gives a plain variable as its name, body or definition', () => {
  const vars = { a: '2 + 4' }
  assert.equal(pasteText(vars, 'a', 'name'), 'a')
  assert.equal(pasteText(vars, 'a', 'body'), '2 + 4')
  assert.equal(pasteText(vars, 'a', 'def'), 'a = 2 + 4')
})

test('pasteText gives a function as its name, its body after the = or its full definition', () => {
  const vars = { f: 'f(x) = x^2' }
  assert.equal(pasteText(vars, 'f', 'name'), 'f')
  assert.equal(pasteText(vars, 'f', 'body'), 'x ^ 2')
  assert.equal(pasteText(vars, 'f', 'def'), 'f(x) = x^2')
})

test('pasteText of a name that is not defined is just the name', () => {
  assert.equal(pasteText({}, 'zz', 'body'), 'zz')
  assert.equal(pasteText({}, 'zz', 'def'), 'zz')
})

test('joinPaste starts a definition on its own statement after what is typed', () => {
  assert.equal(joinPaste('', 'def', 'a = 1'), 'a = 1')
  assert.equal(joinPaste('x = 1', 'def', 'a = 2'), 'x = 1; a = 2')
})

test('joinPaste multiplies a name onto a name before it', () => {
  assert.equal(joinPaste('a', 'name', 'x'), 'a*x')
  assert.equal(joinPaste('2 +', 'name', 'x'), '2 +x')
})

test('joinPaste brackets a body and multiplies it onto an operand before it', () => {
  assert.equal(joinPaste('', 'body', '2 + 4'), '2 + 4')
  assert.equal(joinPaste('3', 'body', '2 + 4'), '3*(2 + 4)')
})

test('joinPaste brackets a body after an operator without multiplying', () => {
  assert.equal(joinPaste('3*', 'body', '2 + 4'), '3*(2 + 4)')
  assert.equal(joinPaste('10 - ', 'body', '2 + 4'), '10 - (2 + 4)')
  assert.equal(joinPaste('2^', 'body', 'x + 1'), '2^(x + 1)')
})

test('joinPaste closes an opening bracket around a body, as a call would', () => {
  assert.equal(joinPaste('f(', 'body', '2 + 4'), 'f(2 + 4)')
})

test('joinPaste adds no brackets after a comma, equals or line break', () => {
  assert.equal(joinPaste('a = ', 'body', '2 + 4'), 'a = 2 + 4')
  assert.equal(joinPaste('f(1,', 'body', '2 + 4'), 'f(1,2 + 4')
  assert.equal(joinPaste('x\n', 'body', '2 + 4'), 'x\n2 + 4')
})

test('joinPaste multiplies a body onto a closing bracket before it', () => {
  assert.equal(joinPaste('(1+2)', 'body', '2 + 4'), '(1+2)*(2 + 4)')
})

test('pasteAt inserts at the caret and puts the caret after the piece', () => {
  assert.deepEqual(pasteAt('', 0, 0, 'body', '2 + 4'), { text: '2 + 4', caret: 5 })
})

test('pasteAt inserts mid-text before the text after the caret', () => {
  assert.deepEqual(pasteAt('a + b', 1, 1, 'name', 'x'), { text: 'a*x + b', caret: 3 })
})

test('pasteAt replaces the selected text', () => {
  assert.deepEqual(pasteAt('a + b', 0, 1, 'name', 'x'), { text: 'x + b', caret: 1 })
})

test('pasteAt at the end of the text appends like joinPaste', () => {
  assert.deepEqual(pasteAt('3 + ', 4, 4, 'body', '2 + 4'), { text: '3 + (2 + 4)', caret: 11 })
  assert.deepEqual(pasteAt('a', 1, 1, 'def', 'b = 2'), { text: 'a; b = 2', caret: 8 })
})

test('pasteAt puts a * between a body and an operand to its right', () => {
  assert.deepEqual(pasteAt('3+1', 2, 2, 'body', '2+4'), { text: '3+(2+4)*1', caret: 7 })
})

test('pasteAt brackets a body that has an operand to its right', () => {
  assert.deepEqual(pasteAt('1', 0, 0, 'body', '2 + 4'), { text: '(2 + 4)*1', caret: 7 })
  assert.deepEqual(pasteAt('+1', 0, 0, 'body', '2 + 4'), { text: '(2 + 4)+1', caret: 7 })
  assert.deepEqual(pasteAt('f(1)', 2, 2, 'body', '2+4'), { text: 'f((2+4)*1)', caret: 7 })
})

test('pasteAt puts a * between a name and an operand to its right', () => {
  assert.deepEqual(pasteAt('1', 0, 0, 'name', 'x'), { text: 'x*1', caret: 1 })
})

test('pasteAt looks past a selection for the operand to the right', () => {
  assert.deepEqual(pasteAt('3+11', 2, 3, 'name', 'x'), { text: '3+x*1', caret: 3 })
})

test('pasteAt adds no * before an operator or a space', () => {
  assert.deepEqual(pasteAt('3+1', 1, 1, 'name', 'x'), { text: '3x+1', caret: 2 })
  assert.deepEqual(pasteAt('3+ 1', 2, 2, 'name', 'x'), { text: '3+x 1', caret: 3 })
})

test('a lone operator on an empty input continues the last result', () => {
  const leader = '..'
  for (const op of ['+', '*', '/', '^']) {
    assert.deepEqual(ansLead('', op, { hasAns: true, leader }), { text: `ans${op}`, caret: 4 })
  }
})

test('a minus, a longer input, no result or a typed start of the leader leave the input alone', () => {
  const leader = '++'
  assert.equal(ansLead('', '-', { hasAns: true, leader }), undefined)
  assert.equal(ansLead('', '+', { hasAns: false, leader }), undefined)
  assert.equal(ansLead('2', '2+', { hasAns: true, leader }), undefined)
  assert.equal(ansLead('', '++', { hasAns: true, leader }), undefined)
  assert.equal(ansLead('', '+', { hasAns: true, leader }), undefined)
  assert.equal(ansLead('', '*', { hasAns: true, leader: '**' }), undefined)
})

test('an input with a definition, an equation or several statements joins as a statement', () => {
  assert.equal(recallForm('2+3'), 'body')
  assert.equal(recallForm('x = 2+3'), 'def')
  assert.equal(recallForm('2+3; 4'), 'def')
  assert.equal(recallForm('2+3\n4'), 'def')
  assert.equal(recallForm('x==2'), 'body')
  assert.equal(recallForm('[1,2;3,4]'), 'body')
  assert.equal(recallForm('x in {2, -2}'), 'def')
})

test('a tapped definition joins at the end of the input, never inside it', () => {
  assert.deepEqual(inputInsert('x = 2')('3+4', 1, 1), { text: '3+4; x = 2', caret: 10 })
  assert.deepEqual(inputInsert('2+3')('', 0, 0), { text: '2+3', caret: 3 })
})

test('a tapped result is bracketed only where pasteAt would not bracket it', () => {
  assert.deepEqual(pasteResultAt('', 0, 0, '-3'), { text: '(-3)', caret: 4 })
  assert.deepEqual(pasteResultAt('2', 1, 1, '-3'), { text: '2*(-3)', caret: 6 })
  assert.deepEqual(pasteResultAt('2+', 2, 2, '-3'), { text: '2+(-3)', caret: 6 })
  assert.deepEqual(pasteResultAt('sqrt(', 5, 5, '-3'), { text: 'sqrt(-3)', caret: 8 })
  assert.deepEqual(pasteResultAt('1', 0, 0, '-3'), { text: '(-3)*1', caret: 4 })
  assert.deepEqual(pasteResultAt('', 0, 0, '5'), { text: '5', caret: 1 })
  assert.equal(resultInsert('7 cm')('', 0, 0).text, '(7 cm)')
})

test('an approximation that repeats the exact result is not shown, and taps the exact text', async () => {
  const hidden = entry(await calculate('5 km/(3 hour)', {}))
  assert.equal(showsNumeric(hidden), false)
  assert.equal(exactResultPiece(hidden), '1.6666666666667 km / hour')
})

test('an approximation that differs from the exact text is shown', async () => {
  assert.equal(showsNumeric(entry(await calculate('1/7+1', {}))), true)
})

test('a history entry saved before the change, with the same numeric and symbolic text, shows no approximation', () => {
  const saved = entry({
    numeric: '1.6666666666667 km / hour',
    symbolic: '1.6666666666667 km / hour',
    symbolicTex: '1.6666666666667\\,\\text{km}/\\text{hour}',
  })
  assert.equal(showsNumeric(saved), false)
})

test('a decimal that prints the same at display precision shows no approximation and taps its exact value', async () => {
  const sum = entry(await calculate('0.1+0.2', {}))
  assert.equal(showsNumeric(sum), false)
  assert.equal(exactResultPiece(sum), '0.3')
})

const entry = (fields: Partial<Entry>): Entry => ({
  input: '',
  inputTex: '',
  numeric: '',
  symbolic: '',
  symbolicTex: '',
  ...fields,
})

test('a numeric value that prints the same as the exact result is not shown again', () => {
  assert.equal(showsNumeric(entry({ numeric: '1', symbolic: '1', symbolicTex: '1' })), false)
})

test('a numeric value that differs from the exact result is still shown', () => {
  assert.equal(
    showsNumeric(entry({ numeric: '0.25', symbolic: '1/4', symbolicTex: '\\frac14' })),
    true,
  )
})

test('a numeric value with no exact result beside it is shown', () => {
  assert.equal(showsNumeric(entry({ numeric: '5' })), true)
})

test('the exact result inserts its ans', () => {
  assert.equal(
    exactResultPiece(entry({ numeric: '5', symbolic: '5', symbolicTex: '5', ans: '5' })),
    '5',
  )
})

test('an exact result that repeats the value inserts the value when its ≈ button is hidden', () => {
  assert.equal(exactResultPiece(entry({ numeric: '5', symbolic: '5', symbolicTex: '5' })), '5')
})

test('an exact result that differs from the value and has no ans has nothing to insert', () => {
  assert.equal(
    exactResultPiece(entry({ numeric: '0.25', symbolic: '1/4', symbolicTex: '\\frac14' })),
    '',
  )
})

test('when the ≈ value is hidden, the exact result inserts the value rather than its ans', () => {
  const hidden = entry({
    numeric: '1.6666666666667 km / hour',
    symbolic: '1.6666666666667 km / hour',
    symbolicTex: '1.6666666666667\\,\\text{km}/\\text{hour}',
    ans: '((5 km) / (3 hour))',
  })
  assert.equal(exactResultPiece(hidden), '1.6666666666667 km / hour')
})

test('a pasted bracketed value before @m multiplies on, so the unit stays a unit', () => {
  assert.equal(pasteAt('@m', 0, 0, 'body', 'x').text, '(x)*@m')
})

test('a recalled body drops its comments, so it cannot comment out what follows it', () => {
  assert.equal(inputInsert('2+3 # x = 4')('2', 1, 1).text, '2*(2+3)')
  assert.equal(pasteAt('2 + 5', 2, 2, 'body', '3 # c').text, '2 *(3)+ 5')
})

test('a definition typed after a comment line goes on the next line, not after the comment', () => {
  assert.equal(joinPaste('2 # c', 'def', 'a = 2'), '2 # c\na = 2')
  assert.equal(inputInsert('a = 2')('2 # c', 5, 5).text, '2 # c\na = 2')
})

test('a body typed after a comment line goes on the next line', () => {
  assert.equal(joinPaste('2 # c', 'body', '3+4'), '2 # c\n3+4')
})

test('a comment typed with the caret inside it keeps the paste inside the comment', () => {
  assert.equal(pasteAt('2 # c hello', 5, 5, 'body', '3').text, '2 # c3 hello')
})

test('a body pasted at the end of a line with a comment keeps the rest of the text as code', () => {
  assert.equal(pasteAt('2 # c\n5', 5, 5, 'body', '3').text, '2 # c\n3\n5')
})

test('recalling a comment-only input inserts nothing', () => {
  assert.equal(inputInsert('# note')('2', 1, 1).text, '2')
  assert.equal(joinPaste('2', 'body', '# note'), '2')
  assert.equal(joinPaste('a = 1', 'def', '# note'), 'a = 1')
  assert.equal(pasteAt('2 + 5', 1, 1, 'body', '# note').text, '2 + 5')
})
