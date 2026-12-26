import assert from 'node:assert/strict'
import { test } from 'node:test'
import { traceFields } from '../src/graph.ts'

test(
  'a tiny slope is shown as a nonzero number, never zeroed',
  {
    todo: 'shownSlope stops at 20 decimals, so a slope of 1.5e-21 reads as 0 though the rule says a slope is never zeroed',
  },
  () => {
    const shown = traceFields({ name: 'f', x: 0, y: 0, slope: 1.5e-21 }, 1e-4).slope
    assert.notEqual(Number(shown), 0, `shown ${shown}`)
  },
)
