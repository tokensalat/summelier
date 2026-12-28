import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { calculate } from '../src/engine.ts'

// one fixed seed, so every run generates the same numbers
const SEED = propertySeed(20261224)
const RELATIVE_TOLERANCE = 1e-11

// a TeX number as a reader sees it: digit groups are spaces, and \cdot10^{n} is an exponent
const valueOfTex = (tex: string): number =>
  Number(
    tex
      .replace(/\\,/g, '')
      .replace(/\s+/g, '')
      .replace(/\\cdot10\^\{([+-]?\d+)\}/, 'e$1'),
  )

const agreesWith = (shown: number, full: number) =>
  Math.abs(shown - full) <= RELATIVE_TOLERANCE * Math.abs(full)

// a finite number of a magnitude a calculator meets, with the zero it may be
const number = fc
  .double({ min: -1e25, max: 1e25, noNaN: true, noDefaultInfinity: true })
  .filter((x) => x === 0 || Math.abs(x) >= 1e-12)

test('a shown number parses to within 1e-11 of its value, in text and in TeX, and the two agree', async () => {
  await fc.assert(
    fc.asyncProperty(number, async (full) => {
      const shown = await calculate(String(full), {})
      const fromText = Number(shown.symbolic)
      const fromTex = valueOfTex(shown.symbolicTex)
      assert.ok(agreesWith(fromText, full), `${shown.symbolic} for ${full}`)
      assert.ok(agreesWith(fromTex, full), `${shown.symbolicTex} for ${full}`)
      assert.ok(agreesWith(fromTex, fromText), `${shown.symbolicTex} vs ${shown.symbolic}`)
      if (shown.numeric !== '')
        assert.ok(agreesWith(Number(shown.numeric), full), `${shown.numeric} for ${full}`)
    }),
    { seed: SEED, numRuns: propertyRuns(300) },
  )
})
