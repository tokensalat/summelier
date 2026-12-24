import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsesTex, renderFullSizeTex, renderTex } from '../src/tex.ts'

// KaTeX draws what it cannot parse in red, which is its error colour in the markup
const drawsError = (html: string) => html.includes('#cc0000')

test('the constants Compute Engine writes as commands are drawn, not in red', () => {
  assert.ok(!drawsError(renderTex('\\exponentialE^{y}')))
  assert.ok(!drawsError(renderTex('\\imaginaryI')))
})

test('renderTex draws a command KaTeX does not know as an error instead of throwing', () => {
  assert.ok(drawsError(renderTex('\\noSuchCommand')))
})

test('parsesTex accepts the constants Compute Engine writes', () => {
  assert.equal(parsesTex('\\exponentialE^{y} + \\imaginaryI'), true)
})

test('parsesTex rejects a command KaTeX does not know', () => {
  assert.equal(parsesTex('\\noSuchCommand'), false)
})

test('renderFullSizeTex sets its tex at full size, unlike renderTex', () => {
  assert.notEqual(renderFullSizeTex('\\frac{1}{2}'), renderTex('\\frac{1}{2}'))
})

test('renderFullSizeTex still draws the constants, not in red', () => {
  assert.ok(!drawsError(renderFullSizeTex('\\exponentialE')))
})
