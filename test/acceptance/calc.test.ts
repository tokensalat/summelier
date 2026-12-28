import { nextTick } from 'vue'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { freshApp, outputs } from './harness.ts'
import { nameAtHandle, pasteText, type PasteForm } from '../../src/recall.ts'

test('a definition feeds later statements on the same line', async () => {
  const app = freshApp()
  const entries = await app.run(['x = 2+4; x*2'])
  assert.deepEqual(outputs(entries), ['6', '12'])
  assert.equal(app.calc.vars.x, '2 + 4')
})

test('a name defined on one line is used on a later line', async () => {
  const app = freshApp()
  assert.deepEqual(outputs(await app.run(['x = 2+4', 'x*2'])), ['6', '12'])
})

test('a redefinition replaces the value for later statements', async () => {
  const app = freshApp()
  const entries = await app.run(['x=1; y=x+1; x=5; y; x+10'])
  assert.deepEqual(outputs(entries), ['1', '2', '5', '2', '15'])
  assert.equal(app.calc.vars.x, '5')
})

test('after a reload, run and calc both use the restored store', async () => {
  const app = freshApp()
  await app.run(['x=2'])
  await nextTick() // the first save lands before another page load overwrites storage
  app.storage.set('summelier:state:v2', JSON.stringify({ history: [], vars: { x: '4' } }))
  await app.reload()
  assert.deepEqual(outputs(await app.run(['x*3'])), ['12'])
  assert.equal(app.calc.vars.x, '4')
})

test('a page load does not write the previous page load pending save into its storage', async () => {
  const first = freshApp()
  await first.run(['x=1'])
  const second = freshApp()
  await nextTick()
  assert.equal(second.storage.size, 0)
})

test('a reload after a previous page load restores nothing from that load', async () => {
  const first = freshApp()
  await first.run(['x=1'])
  const second = freshApp()
  await nextTick()
  const { calc } = await second.reload()
  assert.deepEqual(calc.vars, {})
})

test('a definition keeps the value it was made with after its inputs change', async () => {
  // y is stored already expanded ("1 + 1"), so changing x later does not reach it
  const app = freshApp()
  await app.run(['x=1; y=x+1'])
  assert.deepEqual(outputs(await app.run(['x=5; y'])), ['5', '2'])
  assert.equal(app.calc.vars.y, '1 + 1')
})

test('reload on a page that a newer page has replaced rejects and leaves the newer page alone', async () => {
  const first = freshApp()
  const pending = first.reload()
  const second = freshApp()
  await second.run(['x=7'])
  await assert.rejects(pending, /no longer the active page/)
  assert.equal(second.calc.vars.x, '7')
})

test('a failing statement is reported and the statements after it still run', async () => {
  const app = freshApp()
  const entries = await app.run(['x=1; y=1+; z=3; x+z'])
  assert.deepEqual(outputs(entries), ['1', 'error', '3', '4'])
  assert.equal(entries[1].error, 'Unexpected end of expression')
  assert.equal(entries[1].where?.col, 4)
  assert.equal(app.calc.vars.z, '3')
  assert.equal(app.calc.vars.y, undefined)
})

test('a failing statement does not define its name', async () => {
  const app = freshApp()
  const entries = await app.run(['y=1+; y*2'])
  assert.deepEqual(outputs(entries), ['error', '2y'])
  assert.equal(app.calc.vars.y, undefined)
})

test('remove forgets one name and leaves the others usable', async () => {
  const app = freshApp()
  await app.run(['x=1; y=2'])
  app.calc.remove('x')
  assert.deepEqual(app.calc.vars, { y: '2' })
  assert.deepEqual(outputs(await app.run(['x+1', 'y+1'])), ['x + 1', '3'])
})

test('clearVars forgets every variable and function but keeps the history', async () => {
  const app = freshApp()
  await app.run(['x=1; f(y)=y'])
  app.calc.clearVars()
  assert.deepEqual(app.calc.vars, {})
  assert.equal(app.calc.history.length, 2)
  assert.deepEqual(outputs(await app.run(['x'])), ['x'])
})

test('clear empties the history but keeps variables', async () => {
  const app = freshApp()
  await app.run(['x=1; 2+2'])
  app.calc.clear()
  assert.equal(app.calc.history.length, 0)
  assert.deepEqual(app.calc.vars, { x: '1' })
  assert.deepEqual(outputs(await app.run(['x+1'])), ['2'])
})

test('a multi-line input runs one statement per line, with definitions carried down', async () => {
  const app = freshApp()
  const entries = await app.run(['x = 1\ny = x + 1\nx*y'])
  assert.deepEqual(outputs(entries), ['1', '2', '2'])
  assert.deepEqual(
    app.calc.history.map((entry) => entry.input),
    ['x = 1', 'y = x + 1', 'x*y'],
  )
})

test('history records each statement with its input, result kind and value', async () => {
  const app = freshApp()
  await app.run(['x = 2+4; x*2', '1+2'])
  assert.deepEqual(
    app.calc.history.map((entry) => ({
      input: entry.input,
      kind: entry.kind,
      symbolic: entry.symbolic,
    })),
    [
      { input: 'x = 2+4', kind: 'def', symbolic: '6' },
      { input: 'x*2', kind: 'expr', symbolic: '12' },
      { input: '1+2', kind: 'expr', symbolic: '3' },
    ],
  )
})

test('history keeps a failed statement as an error entry with no result', async () => {
  const app = freshApp()
  await app.run(['2+3', '1+;', 'x=4'])
  const [, failed] = app.calc.history
  assert.equal(failed.input, '1+')
  assert.equal(failed.error, 'Unexpected end of expression')
  assert.equal(failed.symbolic, '')
  assert.equal(failed.kind, undefined)
  assert.equal(app.calc.history.length, 3)
  assert.equal(app.calc.history[2].symbolic, '4')
})

test('the second defined variable is reached by handle 2', async () => {
  const app = freshApp()
  await app.run(['x = 1', 'y = 2'])
  assert.equal(nameAtHandle(Object.keys(app.calc.vars), '2'), 'y')
})

test('a function and a variable paste as their name, body or definition', async () => {
  const app = freshApp()
  await app.run(['f(x) = x^2', 'a = 2+4'])
  const forms: PasteForm[] = ['name', 'body', 'def']
  const pasted = (name: string) => forms.map((form) => pasteText(app.calc.vars, name, form))
  assert.deepEqual(pasted('f'), ['f', 'x ^ 2', 'f(x) = x ^ 2'])
  assert.deepEqual(pasted('a'), ['a', '2 + 4', 'a = 2 + 4'])
})

test('ans is the last result, usable in the same line after a semicolon', async () => {
  const app = freshApp()
  assert.deepEqual(outputs(await app.run(['2+3; ans*2'])), ['5', '10'])
})

test('a failed line and an equation leave ans at the last result', async () => {
  const app = freshApp()
  assert.deepEqual(outputs(await app.run(['2+3', '1+', 'x+2=4', 'ans*2'])), [
    '5',
    'error',
    'x = 2',
    '10',
  ])
})

test('ans with no earlier result is an error', async () => {
  const app = freshApp()
  assert.deepEqual(outputs(await app.run(['ans'])), ['error'])
})

test('a value definition sets ans and a function definition does not', async () => {
  const app = freshApp()
  const [, definition, next] = await app.run(['y = 4', 'f(x) = x', 'ans+1'])
  assert.equal(definition.ans, undefined)
  assert.deepEqual(outputs([next]), ['5'])
})

test('clearing the history clears ans', async () => {
  const app = freshApp()
  await app.run(['2+3'])
  app.calc.clear()
  assert.deepEqual(outputs(await app.run(['ans'])), ['error'])
})

test('ans survives a reload and is never a variable', async () => {
  const app = freshApp()
  await app.run(['2+3'])
  const { calc } = await app.reload()
  assert.deepEqual(outputs(await calc.evaluate('ans*2')), ['10'])
  assert.equal(calc.vars.ans, undefined)
})

test('ans cannot be assigned', async () => {
  const app = freshApp()
  assert.deepEqual(outputs(await app.run(['ans = 5'])), ['error'])
})

test('repeated ans*ans in the history keeps each stored ans short', async () => {
  const app = freshApp()
  await app.run(['2', ...Array<string>(6).fill('ans*ans')])
  const last = app.calc.history.at(-1)
  assert.equal(last?.symbolic, '18446744073709551616')
  assert.ok((last?.ans ?? '').length < 60, last?.ans)
})

test('a result too long for ans blocks an older ans instead of silently using it', async () => {
  const app = freshApp()
  const entries = await app.run(['5', 'x+1', ...Array<string>(8).fill('ans*ans')])
  assert.match(entries.at(-1)?.error ?? '', /can't be used as ans/)
  assert.equal(app.calc.ans, '')
})
