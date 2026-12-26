import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { propertySeed, propertyRuns } from './propertyOptions.ts'
import { findSpecialPoints, type SpecialView } from '../src/specialPoints.ts'

// one fixed seed for every property, so CI generates the same values on every run
const SEED = propertySeed(20261229)
const RUNS = propertyRuns(100)
const COLUMNS = 600

// a view of the zoom's width, with the height of the curve's own values plus a margin
const viewOf = (zoom: number, values: readonly number[]): SpecialView => {
  const x0 = -8 * zoom
  const x1 = 8 * zoom
  const low = Math.min(...values)
  const high = Math.max(...values)
  const margin = (high - low) * 0.05 || 1
  return { x0, x1, y0: low - margin, y1: high + margin, columns: COLUMNS }
}

// integer roots at least four columns apart, so each one is its own zero in the view
test('a polynomial with integer roots has a zero at each root in view, and none else', () => {
  const roots = fc.uniqueArray(fc.integer({ min: -5, max: 5 }), { minLength: 1, maxLength: 3 })
  fc.assert(
    fc.property(
      roots,
      fc.constantFrom(1, -1, 0.5, 100),
      fc.constantFrom(0.1, 1, 4),
      (rootList, scale, zoom) => {
        const f = (x: number) => scale * rootList.reduce((p, r) => p * (x - r), 1)
        const xs = Array.from(
          { length: COLUMNS + 1 },
          (_, i) => -8 * zoom + (16 * zoom * i) / COLUMNS,
        )
        const view = viewOf(zoom, xs.map(f))
        const column = (view.x1 - view.x0) / COLUMNS
        const found = findSpecialPoints([f], view)
          .filter((p) => p.kind === 'zero')
          .map((p) => p.x)
        const wanted = rootList.filter((r) => r >= view.x0 && r <= view.x1)
        assert.equal(found.length, wanted.length, `roots ${rootList} found ${found}`)
        for (const root of wanted) {
          assert.ok(
            found.some((x) => Math.abs(x - root) <= column),
            `root ${root} in ${found}`,
          )
        }
      },
    ),
    { seed: SEED, numRuns: RUNS },
  )
})

test(
  'a zero exactly on the left edge of the view is marked',
  {
    todo: 'a zero on the first sample column has no sign change on either side of it, so it is never checked',
  },
  () => {
    const found = findSpecialPoints([(x) => x], { x0: 0, x1: 8, y0: -8, y1: 8, columns: 8 })
    assert.ok(
      found.some((p) => p.kind === 'zero' && Math.abs(p.x) < 1e-9),
      `found ${JSON.stringify(found)}`,
    )
  },
)

test(
  'a zero exactly on the right edge of the view is marked',
  {
    todo: 'a zero on the last sample column has no sign change on either side of it, so it is never checked',
  },
  () => {
    const found = findSpecialPoints([(x) => x], { x0: -8, x1: 0, y0: -8, y1: 8, columns: 8 })
    assert.ok(
      found.some((p) => p.kind === 'zero' && Math.abs(p.x) < 1e-9),
      `found ${JSON.stringify(found)}`,
    )
  },
)
