import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { typedText } from '../src/percent.ts'

// one fixed seed, so every run generates the same inputs
const SEED = propertySeed(20261225)

const PERCENT_ERROR = /^A percent needs a number after/

const word = fc.constantFrom('%', 'of', 'off', 'x', '+', '-', '(', ')', '*', '1', '20', '2.5e1')

// a string with spaces, percent words and comment marks in it, which must all stay as typed
const stringToken = fc
  .array(fc.constantFrom('a', ' ', '%', 'of', '#', '\n'), { maxLength: 6 })
  .map((parts) => `"${parts.join('')}"`)

// a comment runs to the end of its line, so it is followed by a newline
const commentToken = fc
  .array(fc.constantFrom('a', ' ', '%', 'of', '"', '20'), { maxLength: 6 })
  .map((parts) => `#${parts.join('')}`)

const token = fc.oneof(word, stringToken, commentToken)

/** The input and the strings and comments in it, in the order they are typed. */
const inputWithLiterals = fc.array(token, { maxLength: 10 }).map((tokens) => {
  const literals: string[] = []
  const pieces = tokens.map((item) => {
    if (item.startsWith('"')) literals.push(item)
    if (item.startsWith('#')) {
      literals.push(item)
      return `${item}\n`
    }
    return item
  })
  return { input: pieces.join(' '), literals }
})

/** True when every literal appears in `output`, in order, exactly as typed. */
function keptInOrder(output: string, literals: readonly string[]): boolean {
  let from = 0
  for (const literal of literals) {
    const found = output.indexOf(literal, from)
    if (found < 0) return false
    from = found + literal.length
  }
  return true
}

test('every string and comment is kept unchanged when a percent is read', () => {
  fc.assert(
    fc.property(inputWithLiterals, ({ input, literals }) => {
      let output: string
      try {
        output = typedText(input, {}).text
      } catch (error) {
        // a percent with no operand is refused on purpose; the literals are not read then
        if (error instanceof Error && PERCENT_ERROR.test(error.message)) return
        throw error
      }
      assert.ok(
        keptInOrder(output, literals),
        `${JSON.stringify(input)} became ${JSON.stringify(output)}`,
      )
    }),
    { seed: SEED, numRuns: propertyRuns(500) },
  )
})
