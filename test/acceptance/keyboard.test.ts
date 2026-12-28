import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  commandStep,
  DEFAULT_LEADER,
  defaultKeys,
  leaderHit,
  type CmdState,
} from '../../src/commands.ts'
import { nameAtHandle, pasteText } from '../../src/recall.ts'
import { freshApp } from './harness.ts'

test('with the defaults, ,, then p, 2, b pastes the body of the second variable', async () => {
  const app = freshApp()
  await app.run(['x = 2+4', 'y = 3'])
  const keys = defaultKeys()

  assert.equal(leaderHit('a,', 2, ',', DEFAULT_LEADER), true)
  let state: CmdState = { cmd: 'await' }
  let step = commandStep(state, 'p', keys)
  assert.equal(step.action, null)
  state = step.state
  step = commandStep(state, '2', keys)
  assert.equal(step.action, null)
  state = step.state
  step = commandStep(state, 'b', keys)
  assert.deepEqual(step.action, { type: 'paste', handle: '2', form: 'body' })

  const name = nameAtHandle(Object.keys(app.calc.vars), '2')
  assert.equal(name, 'y')
  assert.equal(pasteText(app.calc.vars, 'y', 'body'), '3')
})

test('a single typed comma does not start a command', () => {
  assert.equal(leaderHit('a', 1, ',', DEFAULT_LEADER), false)
})

test('after a variable is deleted, the variables after it take its handles', async () => {
  const app = freshApp()
  await app.run(['a = 1', 'b = 2', 'c = 3'])
  app.calc.remove('b')
  assert.equal(nameAtHandle(Object.keys(app.calc.vars), '2'), 'c')
})

test(',, d 2 deletes the second variable, and the next one moves up to handle 2', async () => {
  const app = freshApp()
  await app.run(['a = 1', 'b = 2', 'c = 3'])
  const keys = defaultKeys()
  let step = commandStep({ cmd: 'await' }, 'd', keys)
  step = commandStep(step.state, '2', keys)
  assert.deepEqual(step.action, { type: 'remove', handle: '2' })

  const name = nameAtHandle(Object.keys(app.calc.vars), '2')
  assert.equal(name, 'b')
  app.calc.remove(name)
  assert.equal(nameAtHandle(Object.keys(app.calc.vars), '2'), 'c')
})
