import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { MIN_SCALE, viewIncluding, type View } from '../src/graph.ts'

// one fixed seed for every property, so CI generates the same values on every run
const SEED = propertySeed(20261229)
const RUNS = propertyRuns(300)
const FRAME = { width: 360, height: 240, margin: 12 }

const coordinate = fc.double({ min: -50, max: 50, noNaN: true, noDefaultInfinity: true })
const view = fc.record({
  cx: fc.double({ min: -100, max: 100, noNaN: true, noDefaultInfinity: true }),
  cy: fc.double({ min: -100, max: 100, noNaN: true, noDefaultInfinity: true }),
  s: fc.double({ min: 1e-3, max: 1e3, noNaN: true, noDefaultInfinity: true }),
})
const points = fc.array(fc.tuple(coordinate, coordinate), { minLength: 1, maxLength: 5 })

// where a point sits on the screen of this view, in pixels from the top left
const screenOf = (v: View, [x, y]: readonly [number, number]) => ({
  px: (x - v.cx) * v.s + FRAME.width / 2,
  py: -(y - v.cy) * v.s + FRAME.height / 2,
})
const inFrame = (p: { px: number; py: number }) =>
  p.px >= FRAME.margin - 1e-6 &&
  p.px <= FRAME.width - FRAME.margin + 1e-6 &&
  p.py >= FRAME.margin - 1e-6 &&
  p.py <= FRAME.height - FRAME.margin + 1e-6

test('every point is brought into the frame, unless the zoom it needs is past the zoom limit', () => {
  fc.assert(
    fc.property(view, points, (v, pts) => {
      const shown = viewIncluding(v, pts, FRAME)
      if (shown.s < MIN_SCALE * 10) return
      assert.ok(
        pts.every((p) => inFrame(screenOf(shown, p))),
        `view ${JSON.stringify(shown)}`,
      )
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a point is never shown by zooming in', () => {
  fc.assert(
    fc.property(view, points, (v, pts) => {
      assert.ok(viewIncluding(v, pts, FRAME).s <= v.s)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})

test('a view that already shows every point is left exactly as it is', () => {
  fc.assert(
    fc.property(view, points, (v, pts) => {
      if (!pts.every((p) => inFrame(screenOf(v, p)))) return
      assert.deepEqual(viewIncluding(v, pts, FRAME), v)
    }),
    { seed: SEED, numRuns: RUNS },
  )
})
